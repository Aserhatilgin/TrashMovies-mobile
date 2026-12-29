import assert from 'node:assert/strict';
import test from 'node:test';
import { configureStore } from '@reduxjs/toolkit';
import type { User } from '@supabase/supabase-js';
import auth, { clearAuth, setAuth } from '../../store/authSlice.ts';
import scoredDailyGame, { loadGameProgress, requestScoredGame } from '../../store/scoredDailyGameSlice.ts';
import type { scoredGameService } from '../../services/dailyGame';
import {
  answerRequestId, classifyGameRpcFailure, estimatedServerTime, GameRequestError, parseGameProgress,
  parseScoredGame, type GameProgress, type ScoredGameSnapshot,
} from './scoredGame.ts';

const today = '2027-01-02';
const serverNow = '2027-01-02T20:59:45Z';
const deadlineAt = '2027-01-02T21:00:45Z';
const attemptId = 'c6bff667-992b-4de4-bda4-11466b96d1ef';
const film = 'Synthetic quiz film';
const ready = parseScoredGame({ status: 'ready', today, serverNow, film, questionCount: 5, durationSeconds: 60 });
const round = { attemptId, playDay: today, today, serverNow, deadlineAt, film, questionCount: 5 };
const question = { position: 1, questionId: 'director', prompt: 'Who directed this film?', options: ['A', 'B', 'C'] };
const active = parseScoredGame({ ...round, status: 'active', question, answeredCount: 0, revision: 0 });
const next = parseScoredGame({
  ...round, status: 'active', question: { ...question, position: 2, questionId: 'actor' },
  answeredCount: 1, revision: 1, answerStatus: 'accepted',
});
const completed = parseScoredGame({
  ...round, status: 'completed', today: '2027-01-03', serverNow: deadlineAt, finishReason: 'expired',
  answeredCount: 1, revision: 2, correct: 1, incorrect: 0, unanswered: 4, points: 20,
  review: Array.from({ length: 5 }, (_, i) => ({
    ...question, position: i + 1, questionId: 'q' + i, selectedOption: i === 0 ? 0 : null,
    correctOption: 0, explanation: 'A fixture explanation',
  })),
});

const score = (totalPoints: number): GameProgress => ({
  totalPoints, level: 1, title: 'Çaylak', levelThreshold: 0, nextLevelThreshold: 200, pointsToNextLevel: 200 - totalPoints,
});

function user(id: string): User { return { id, aud: 'authenticated', created_at: '', app_metadata: {}, user_metadata: {} }; }
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function fixture(overrides: Partial<typeof scoredGameService> = {}) {
  const service: typeof scoredGameService = {
    state: async () => ready, answer: async () => next, start: async () => active,
    sync: async () => completed, progress: async () => score(20), ...overrides,
  };
  const store = configureStore({
    reducer: { auth, scoredDailyGame },
    middleware: getDefault => getDefault({ thunk: { extraArgument: { scoredGameService: service } } }),
  });
  store.dispatch(setAuth(user('A')));
  const session = () => ({ userId: store.getState().auth.user!.id, sessionGeneration: store.getState().auth.sessionGeneration });
  const open = () => store.dispatch(requestScoredGame({ ...session(), viewAttemptId: null, kind: 'start', day: today }));
  const load = () => store.dispatch(requestScoredGame({ ...session(), viewAttemptId: null, kind: 'load', attemptId: null }));
  const submit = (option = 0, questionId = 'director', position = 1) => store.dispatch(
    requestScoredGame({ ...session(), viewAttemptId: attemptId, kind: 'answer', attemptId, questionId, position, option }),
  );
  const sync = () => store.dispatch(requestScoredGame({ ...session(), viewAttemptId: attemptId, kind: 'sync', attemptId }));
  const game = () => store.getState().scoredDailyGame;
  return { store, session, open, load, submit, sync, game };
}

test('the active DTO preserves only display data; the finalized DTO retains the immediate server review and score', () => {
  assert.deepEqual(parseScoredGame({
    ...round, status: 'active', answeredCount: 0, revision: 0,
    question: { ...question, correctOption: 1, explanation: 'excluded' }, points: 100,
  }), active);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.points, 20);
  assert.equal(completed.review[1].selectedOption, null);
  assert.equal(completed.review[1].explanation, 'A fixture explanation');
  assert.throws(() => parseScoredGame({ ...round, status: 'active', answeredCount: 0, revision: 0, question: { ...question, position: 2 } }));
  assert.deepEqual(parseGameProgress({ ...score(20), history: [{ points: 20 }] }), score(20));
});

test('availability, error classes and monotonic server clock stay distinct', () => {
  for (const availability of ['legacy', 'activation_pending', 'package_missing', 'paused']) {
    const response = parseScoredGame({ status: 'unavailable', serverNow, today, availability });
    assert.equal(response.status, 'unavailable');
    assert.equal(response.availability, availability);
  }
  assert.throws(() => parseScoredGame({ status: 'unavailable', serverNow, today }));
  assert.deepEqual([classifyGameRpcFailure({ status: 0 }, 'load'), classifyGameRpcFailure({ code: '28000' }, 'save'),
    classifyGameRpcFailure({ code: 'PGRST202' }, 'load'), classifyGameRpcFailure({ status: 500 }, 'save')],
  ['network', 'session', 'backendUnavailable', 'save']);
  const anchor = { serverNow: Date.parse(serverNow), observedAt: 100 };
  assert.equal(estimatedServerTime(anchor, 60100), Date.parse(deadlineAt));
  assert.equal(estimatedServerTime(anchor, 50), Date.parse(serverNow));
  assert.match(answerRequestId(1, 0), /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/);
  assert.equal(new Set([1, 2, 3, 4, 5].flatMap(pos => [0, 1, 2].map(choice => answerRequestId(pos, choice)))).size, 15);
});

test('a failed answer keeps its exact retry intent and ignores competing taps or stale questions', async () => {
  const ack = deferred<ScoredGameSnapshot>();
  const calls: unknown[][] = [];
  const f = fixture({ answer: async (...args) => {
    calls.push(args.slice(0, 4));
    if (calls.length === 1) return ack.promise;
    return next;
  } });
  await f.load().unwrap();
  await f.open().unwrap();
  const first = f.submit();
  assert.equal((await f.submit(1)).meta.requestStatus, 'rejected');
  ack.reject(new GameRequestError('network'));
  await assert.rejects(first.unwrap(), /network/);
  assert.equal(calls.length, 1);
  assert.equal(f.game().snapshot?.status, 'active');
  assert.equal(f.game().error, 'network');
  assert.equal(f.game().pendingAnswer?.option, 0);
  assert.equal((await f.submit(0, 'actor', 2)).meta.requestStatus, 'rejected');
  assert.equal((await f.submit(2)).meta.requestStatus, 'rejected');
  await f.submit().unwrap();
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(f.game().pendingAnswer, null);
  assert.equal((await f.submit(0, 'actor', 2)).meta.requestStatus, 'rejected', 'accepted answers retain the short tap lock');
});

test('a new result supersedes a pending score refresh and uses the explicit attempt id after midnight', async () => {
  const oldProgress = deferred<GameProgress>();
  const freshProgress = deferred<GameProgress>();
  const calls: string[] = [];
  let reads = 0;
  const f = fixture({
    progress: async () => (++reads === 1 ? oldProgress : freshProgress).promise,
    sync: async (_userId, id) => { calls.push(id); return completed; },
  });
  await f.load().unwrap();
  await f.open().unwrap();
  const old = f.store.dispatch(loadGameProgress(f.session()));
  await f.sync().unwrap();
  assert.deepEqual(calls, [attemptId]);
  assert.equal(f.game().snapshot?.status, 'completed');
  const freshRequest = f.game().progressRequestId;
  oldProgress.resolve(score(0));
  await old;
  assert.equal(f.game().progress, null);
  assert.equal(f.game().progressRequestId, freshRequest);
  freshProgress.resolve(score(20));
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(f.game().progress?.totalPoints, 20);
});

test('logout and account replacement invalidate late game and score responses, including same-account re-login', async () => {
  const staleGame = deferred<ScoredGameSnapshot>();
  const staleScore = deferred<GameProgress>();
  const f = fixture({ start: async () => staleGame.promise, progress: async () => staleScore.promise });
  await f.load().unwrap();
  const pending = f.open();
  const oldScore = f.store.dispatch(loadGameProgress(f.session()));
  f.store.dispatch(clearAuth());
  f.store.dispatch(setAuth(user('B')));
  f.store.dispatch(clearAuth());
  f.store.dispatch(setAuth(user('A')));
  await f.load().unwrap();
  staleGame.resolve(completed);
  staleScore.resolve(score(20));
  await Promise.all([pending, oldScore]);
  assert.deepEqual(f.game().snapshot, ready);
  assert.equal(f.game().progress, null);
  assert.equal(f.game().pendingAnswer, null);
});

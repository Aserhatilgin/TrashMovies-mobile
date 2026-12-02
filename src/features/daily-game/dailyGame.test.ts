import assert from 'node:assert/strict';
import test from 'node:test';
import { configureStore } from '@reduxjs/toolkit';
import type { User } from '@supabase/supabase-js';
import authReducer, { clearAuth, setAuth } from '../../store/authSlice.ts';
import gameReducer, { runDailyGame, type DailyGameServices } from '../../store/dailyGameSlice.ts';
import { currentLang as lang } from '../../constants/Translations.ts';
import { istanbulDate } from '../../utils/istanbulDate.ts';
import { DAILY_GAME, acceptAnswer, attemptStorageKey, finishExpiredAttempt, gameResult, parseAttempt, remainingSeconds, startAttempt } from './model.ts';
import { createDailyGameRepository, type GameStorage } from './repository.ts';
import { dailyGamePackageId, parseDailyGamePackage, type DailyGameQuestionPackage } from './questionPackage.ts';

const START = Date.parse('2026-11-18T10:00:00Z');
const DAY = '2026-11-18';
function fixture() {
  let now = START, writes = 0;
  const values = new Map<string, string>();
  const storage: GameStorage = {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => { writes++; values.set(key, value); },
  };
  const clock = () => now;
  const repository = createDailyGameRepository(storage, clock);
  return { values, storage, repository, clock, advance: (ms: number) => { now += ms; }, writes: () => writes };
}
function user(id: string): User { return { id, aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' }; }
function draculaPackage(day: string): DailyGameQuestionPackage {
  const [director, actor, decade, language, runtime] = DAILY_GAME.questions;
  const copies = lang.dailyGame.questions;
  const copy = (id: keyof typeof copies) => ({ ...copies[id], options: [...copies[id].options] as [string, string, string] });
  return {
    day, tmdbId: 135812,
    game: { ...DAILY_GAME, id: dailyGamePackageId(day, 135812), questions: [director, actor, decade, language, runtime] },
    copy: { film: 'Dracula 3D', questions: {
      director: copy('director'), actor: copy('actor'), decade: copy('decade'), language: copy('language'), runtime: copy('runtime'),
    } },
  };
}

function harness(f = fixture(), fetchDailyGamePackage: DailyGameServices['fetchDailyGamePackage'] = async (day) => draculaPackage(day)) {
  const services: DailyGameServices = { dailyGame: f.repository, fetchDailyGamePackage };
  const store = configureStore({ reducer: { auth: authReducer, dailyGame: gameReducer },
    middleware: (defaults) => defaults({ thunk: { extraArgument: services } }) });
  store.dispatch(setAuth(user('A')));
  const request = (operation: 'load' | 'start' | 'expire') => {
    const day = istanbulDate(new Date(f.clock()));
    const session = { userId: store.getState().auth.user!.id, sessionGeneration: store.getState().auth.sessionGeneration, day };
    return store.dispatch(runDailyGame(operation === 'load' ? { ...session, operation }
      : { ...session, operation, quizId: dailyGamePackageId(day, 135812) }));
  };
  const answer = (question: number, option: number) => store.dispatch(runDailyGame({
    userId: store.getState().auth.user!.id, sessionGeneration: store.getState().auth.sessionGeneration,
    day: istanbulDate(new Date(f.clock())), operation: 'answer', question, option,
    quizId: dailyGamePackageId(istanbulDate(new Date(f.clock())), 135812),
  }));
  return { f, store, services, request, answer };
}

test('fixture has the five requested templates, three translated options, one valid answer and explanations', () => {
  assert.equal(DAILY_GAME.questions.length, 5);
  assert.equal(DAILY_GAME.durationMs, 60_000);
  for (const question of DAILY_GAME.questions) {
    const copy = lang.dailyGame.questions[question.id];
    assert.equal(copy.options.length, 3);
    assert.equal(new Set(copy.options).size, 3);
    assert.ok(copy.options[question.correctOption]);
    assert.ok(copy.prompt && copy.explanation);
  }
});

test('visiting/loading before Start never creates an attempt or starts the timer', async () => {
  const f = fixture();
  assert.equal(await f.repository.load('A', DAY), null);
  f.advance(90_000);
  assert.equal(await f.repository.load('A', DAY), null);
  assert.equal(f.writes(), 0);
  const attempt = await f.repository.start('A', DAY);
  assert.equal(attempt.startedAt, START + 90_000);
  assert.equal(attempt.deadlineAt, START + 150_000);
});

test('finishing all five early persists correct, incorrect and blank totals and never finishes twice', async () => {
  const f = fixture();
  await f.repository.start('A', DAY);
  let result;
  for (const [index, option] of [0, 0, 2, 1, 1].entries()) {
    f.advance(400);
    result = await f.repository.answer('A', DAY, index, option);
  }
  assert.ok(result);
  assert.deepEqual(gameResult(result), { correct: 3, incorrect: 2, unanswered: 0 });
  assert.equal(result.completedAt, START + 2000);
  const writes = f.writes();
  f.advance(60_000);
  assert.deepEqual(await f.repository.load('A', DAY), result);
  assert.deepEqual(await f.repository.start('A', DAY), result);
  assert.deepEqual(await f.repository.answer('A', DAY, 4, 0), result);
  assert.equal(f.writes(), writes);
});

test('no answers + exact timeout produces five blanks and rejects a touch at the deadline', async () => {
  const f = fixture();
  const attempt = await f.repository.start('A', DAY);
  f.advance(60_000);
  const result = await f.repository.answer('A', DAY, 0, 0);
  assert.ok(result);
  assert.deepEqual(gameResult(result), { correct: 0, incorrect: 0, unanswered: 5 });
  assert.equal(result.completedAt, attempt.deadlineAt);
  const writes = f.writes();
  assert.deepEqual(await f.repository.load('A', DAY), result);
  assert.equal(f.writes(), writes);
});

test('partial completion + timeout preserves both answers and marks only remaining questions blank', async () => {
  const f = fixture();
  await f.repository.start('A', DAY);
  await f.repository.answer('A', DAY, 0, 0);
  f.advance(400);
  await f.repository.answer('A', DAY, 1, 2);
  f.advance(59_600);
  const result = await f.repository.load('A', DAY);
  assert.ok(result);
  assert.deepEqual(gameResult(result), { correct: 1, incorrect: 1, unanswered: 3 });
  assert.equal(result.completedAt, START + 60_000);
});

test('background/tab return and a new repository after app restart reuse the original deadline/question', async () => {
  const f = fixture();
  const first = await f.repository.start('A', DAY);
  await f.repository.answer('A', DAY, 0, 2);
  f.advance(25_000);
  const restarted = createDailyGameRepository(f.storage, f.clock);
  const resumed = await restarted.load('A', DAY);
  assert.ok(resumed);
  assert.equal(resumed.answers.length, 1);
  assert.equal(resumed.deadlineAt, first.deadlineAt);
  assert.equal(remainingSeconds(resumed, f.clock()), 35);
  assert.deepEqual(await restarted.start('A', DAY), resumed);
  f.advance(35_000);
  const expired = await restarted.load('A', DAY);
  assert.ok(expired);
  assert.deepEqual(gameResult(expired), { correct: 0, incorrect: 1, unanswered: 4 });
});

test('completed result reopened after a cold start is byte-equivalent and cannot restart', async () => {
  const f = fixture();
  await f.repository.start('A', DAY);
  f.advance(60_000);
  const result = await f.repository.load('A', DAY);
  const serialized = f.values.get(attemptStorageKey('A', DAY));
  const restarted = createDailyGameRepository(f.storage, f.clock);
  assert.deepEqual(await restarted.start('A', DAY), result);
  assert.equal(f.values.get(attemptStorageKey('A', DAY)), serialized);
});

test('stale question IDs and rapid second taps cannot answer the next question', async () => {
  const f = fixture();
  await f.repository.start('A', DAY);
  await f.repository.answer('A', DAY, 0, 0);
  f.advance(100);
  await f.repository.answer('A', DAY, 0, 2);
  await f.repository.answer('A', DAY, 1, 2);
  assert.equal((await f.repository.load('A', DAY))?.answers.length, 1);
  assert.equal(f.writes(), 2);
  f.advance(250);
  assert.equal((await f.repository.answer('A', DAY, 1, 1))?.answers.length, 2);
});

test('concurrent starts serialize to exactly one saved start time', async () => {
  const f = fixture();
  const [a, b] = await Promise.all([f.repository.start('A', DAY), f.repository.start('A', DAY)]);
  assert.deepEqual(a, b);
  assert.equal(f.writes(), 1);
});

test('fifth-answer/timeout race persists only one completion', async () => {
  const f = fixture();
  await f.repository.start('A', DAY);
  for (let i = 0; i < 4; i++) { f.advance(400); await f.repository.answer('A', DAY, i, 0); }
  f.advance(58_400);
  const [a, b] = await Promise.all([f.repository.answer('A', DAY, 4, 1), f.repository.load('A', DAY)]);
  assert.deepEqual(a, b);
  assert.equal(a?.answers.length, 4);
  assert.equal(a?.completedAt, START + 60_000);
  assert.equal(f.writes(), 6);
});

test('a touch at deadline minus one millisecond is accepted, and a later touch never is', () => {
  const attempt = startAttempt('A', DAY, START);
  assert.equal(acceptAnswer(attempt, 0, 0, START + 59_999).answers.length, 1);
  assert.equal(acceptAnswer(attempt, 0, 0, START + 60_000).answers.length, 0);
  assert.equal(finishExpiredAttempt(attempt, START + 60_001).completedAt, START + 60_000);
});

test('slow storage cannot let a queued answer through after expiry', async () => {
  const f = fixture();
  await f.repository.start('A', DAY);
  const original = f.storage.getItem;
  f.storage.getItem = async (key) => { f.advance(60_000); return original(key); };
  const attempt = await f.repository.answer('A', DAY, 0, 0);
  assert.equal(attempt?.answers.length, 0);
  assert.equal(attempt?.completedAt, START + 60_000);
});

test('different users and Istanbul calendar days have isolated attempts', async () => {
  const f = fixture();
  const a = await f.repository.start('A', DAY);
  await f.repository.answer('A', DAY, 0, 1);
  assert.equal(await f.repository.load('B', DAY), null);
  const b = await f.repository.start('B', DAY);
  assert.equal(b.answers.length, 0);
  f.advance(Date.parse('2026-11-18T21:00:00Z') - START);
  const nextDay = istanbulDate(new Date(f.clock()));
  assert.equal(nextDay, '2026-11-19');
  assert.equal(await f.repository.load('A', nextDay), null);
  const next = await f.repository.start('A', nextDay);
  assert.notEqual(next.deadlineAt, a.deadlineAt);
  assert.equal(next.answers.length, 0);
  assert.ok(f.values.has(attemptStorageKey('A', DAY)));
});

test('storage write errors remain retryable and never overwrite a previously saved answer', async () => {
  const f = fixture();
  const first = await f.repository.start('A', DAY);
  const original = f.storage.setItem;
  f.storage.setItem = async () => { throw new Error('disk unavailable'); };
  await assert.rejects(f.repository.answer('A', DAY, 0, 1));
  assert.deepEqual(await f.repository.load('A', DAY), first);
  f.storage.setItem = original;
  assert.equal((await f.repository.answer('A', DAY, 0, 1))?.answers.length, 1);
});

test('invalid persisted ownership, times, answers and completion are rejected without clearing the attempt', async () => {
  const f = fixture();
  const first = await f.repository.start('A', DAY);
  for (const patch of [{userId:'B'}, {day:'2026-11-19'}, {deadlineAt:START+120_000}, {answers:[{option:3,answeredAt:START}]},
    {answers:[{option:0,answeredAt:START+60_000}]}, {completedAt:START+1000}, {answers:Array(6).fill({option:0,answeredAt:START})}]) {
    const serialized = JSON.stringify({...first,...patch});
    assert.throws(() => parseAttempt(serialized, 'A', DAY));
    f.values.set(attemptStorageKey('A',DAY), serialized);
    await assert.rejects(f.repository.start('A',DAY));
    assert.equal(f.values.get(attemptStorageKey('A',DAY)),serialized);
  }
});

test('Redux rejects double start/answer while persistence is pending', async () => {
  const h = harness();
  await h.request('load').unwrap();
  const first = h.request('start');
  assert.equal(runDailyGame.rejected.match(await h.request('start')),true);
  await first.unwrap();
  const answer = h.answer(0,0);
  assert.equal(runDailyGame.rejected.match(await h.answer(0,2)),true);
  await answer.unwrap();
  assert.equal(h.store.getState().dailyGame.attempt?.answers.length,1);
});

test('late storage responses cannot restore a previous account or same-account obsolete session', async () => {
  const h = harness();
  await h.request('load').unwrap();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const original = h.f.storage.getItem;
  h.f.storage.getItem = async (key) => { await pending; return original(key); };
  const request = h.request('start');
  h.store.dispatch(setAuth(user('B')));
  assert.equal(h.store.getState().dailyGame.attempt,null);
  release();
  await assert.rejects(request.unwrap());
  assert.equal(h.store.getState().dailyGame.attempt,null);
  h.f.storage.getItem=original;
  await h.request('load').unwrap();
  assert.equal(h.store.getState().dailyGame.attempt,null);
  const old = h.request('start');
  h.store.dispatch(clearAuth());
  h.store.dispatch(setAuth(user('B')));
  await assert.rejects(old.unwrap());
  assert.equal(h.store.getState().dailyGame.attempt,null);
});

test('Redux reload resumes, finalizes after background timeout, and keeps completed results on re-entry', async () => {
  const h = harness();
  await h.request('load').unwrap();
  await h.request('start').unwrap();
  await h.answer(0,0).unwrap();
  h.f.advance(30_000);
  await h.request('load').unwrap();
  const active=h.store.getState().dailyGame.attempt!;
  assert.equal(remainingSeconds(active,h.f.clock()),30);
  assert.equal(active.answers.length,1);
  h.f.advance(30_000);
  await h.request('expire').unwrap();
  const final=h.store.getState().dailyGame.attempt!;
  assert.deepEqual(gameResult(final),{correct:1,incorrect:0,unanswered:4});
  assert.equal(runDailyGame.rejected.match(await h.answer(1,1)),true);
  await h.request('load').unwrap();
  assert.deepEqual(h.store.getState().dailyGame.attempt,final);
});

test('Redux refuses yesterday’s stale event at Istanbul midnight and loads a fresh day', async () => {
  const h=harness();
  await h.request('load').unwrap();
  await h.request('start').unwrap();
  h.f.advance(Date.parse('2026-11-18T21:00:00Z')-START);
  const auth=h.store.getState().auth;
  const stale=await h.store.dispatch(runDailyGame({userId:'A',sessionGeneration:auth.sessionGeneration,day:DAY,
    operation:'answer',quizId:dailyGamePackageId(DAY,135812),question:0,option:0}));
  assert.equal(runDailyGame.rejected.match(stale),true);
  await h.request('load').unwrap();
  assert.equal(h.store.getState().dailyGame.day,'2026-11-19');
  assert.equal(h.store.getState().dailyGame.attempt,null);
});

test('December 2 Dracula package starts independently of a finished legacy mock and keeps accounts separate', async () => {
  const f = fixture();
  const day = '2026-12-02';
  f.advance(Date.parse(`${day}T10:00:00Z`) - f.clock());
  await f.repository.start('A', day);
  f.advance(60_000);
  assert.ok((await f.repository.load('A', day))?.completedAt);
  const legacy = f.values.get(attemptStorageKey('A', day));
  const h = harness(f);
  const afterLegacy = await h.request('load').unwrap();
  assert.equal(afterLegacy.questionPackage?.copy.film, 'Dracula 3D');
  assert.equal(afterLegacy.attempt, null);
  const fresh = await h.request('start').unwrap();
  assert.equal(fresh.attempt?.quizId, dailyGamePackageId(day, 135812));
  assert.equal(fresh.attempt?.completedAt, null);
  await h.answer(0, 0).unwrap();
  h.store.dispatch(setAuth(user('B')));
  const b = await h.request('load').unwrap();
  assert.deepEqual(b.questionPackage, afterLegacy.questionPackage);
  assert.equal(b.attempt, null);
  h.store.dispatch(setAuth(user('A')));
  assert.equal((await h.request('load').unwrap()).attempt?.answers.length, 1);
  assert.equal(f.values.get(attemptStorageKey('A', day)), legacy);
});

test('an unavailable package and a request failure stay distinct and retry can recover', async () => {
  let response: 'missing' | 'error' | 'ready' = 'missing';
  const h = harness(fixture(), async (day) => {
    if (response === 'error') throw new Error('network');
    return response === 'ready' ? draculaPackage(day) : null;
  });
  assert.deepEqual(await h.request('load').unwrap(), { questionPackage: null, attempt: null });
  assert.equal(h.store.getState().dailyGame.hasError, false);
  assert.ok(runDailyGame.rejected.match(await h.request('start')));
  response = 'error';
  await assert.rejects(h.request('load').unwrap(), { message: 'network' });
  assert.equal(h.store.getState().dailyGame.hasError, true);
  response = 'ready';
  assert.equal((await h.request('load').unwrap()).questionPackage?.tmdbId, 135812);
  assert.equal(h.store.getState().dailyGame.hasError, false);
});

test('the mobile parser rejects a mismatched date or malformed questions', () => {
  const packageData = draculaPackage('2026-12-02');
  assert.equal(parseDailyGamePackage(packageData, packageData.day), packageData);
  assert.throws(() => parseDailyGamePackage(packageData, '2026-12-03'));
  packageData.copy.questions.actor.options[1] = packageData.copy.questions.actor.options[0];
  assert.throws(() => parseDailyGamePackage(packageData, packageData.day));
});

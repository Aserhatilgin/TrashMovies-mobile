import assert from 'node:assert/strict';
import test from 'node:test';
import { configureStore } from '@reduxjs/toolkit';
import type { User } from '@supabase/supabase-js';
import authReducer, { clearAuth, setAuth } from '../../store/authSlice.ts';
import gameReducer, { dailyGameView, loadDailyGamePackage, runDailyGame, type DailyGameServices } from '../../store/dailyGameSlice.ts';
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
function packageForDay(day: string, tmdbId = 135812, film = 'Dracula 3D'): DailyGameQuestionPackage {
  const [director, actor, decade, language, runtime] = DAILY_GAME.questions;
  const copies = lang.dailyGame.questions;
  const copy = (id: keyof typeof copies) => ({ ...copies[id], options: [...copies[id].options] as [string, string, string] });
  return {
    day, tmdbId,
    game: { ...DAILY_GAME, id: dailyGamePackageId(day, tmdbId), questions: [director, actor, decade, language, runtime] },
    copy: { film, questions: {
      director: copy('director'), actor: copy('actor'), decade: copy('decade'), language: copy('language'), runtime: copy('runtime'),
    } },
  };
}

function harness(f = fixture(), fetchDailyGamePackage: DailyGameServices['fetchDailyGamePackage'] = async (day) => packageForDay(day)) {
  const services: DailyGameServices = { dailyGame: f.repository, fetchDailyGamePackage };
  const store = configureStore({ reducer: { auth: authReducer, dailyGame: gameReducer },
    middleware: (defaults) => defaults({ thunk: { extraArgument: services } }) });
  store.dispatch(setAuth(user('A')));
  const today = () => istanbulDate(new Date(f.clock()));
  const session = () => ({ userId: store.getState().auth.user!.id, sessionGeneration: store.getState().auth.sessionGeneration });
  const load = (day = today()) => store.dispatch(loadDailyGamePackage({ ...session(), day }));
  const restore = () => store.dispatch(runDailyGame({ ...session(), operation: 'restore' }));
  const open = async () => { await restore().unwrap(); return load().unwrap(); };
  const identity = () => {
    const attempt = store.getState().dailyGame.round?.attempt;
    return { day: attempt?.day ?? today(), quizId: attempt?.quizId ?? dailyGamePackageId(today(), 135812) };
  };
  const request = (operation: 'start' | 'expire') => store.dispatch(runDailyGame(operation === 'start'
    ? { ...session(), operation, day: today(), quizId: store.getState().dailyGame.questionPackage?.game.id ?? 'missing', startedAt: f.clock() }
    : { ...session(), operation, ...identity() }));
  const answer = (question: number, option: number) => store.dispatch(runDailyGame({ ...session(), ...identity(), operation: 'answer', question, option }));
  const view = (keepResult = false) => dailyGameView(store.getState(), today(), keepResult);
  return { f, store, request, answer, load, restore, open, view, session };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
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

test('Redux rejects double start and answer while persistence is pending', async () => {
  const h = harness();
  await h.open();
  const first = h.request('start');
  assert.ok(runDailyGame.rejected.match(await h.request('start')));
  await first.unwrap();
  const answer = h.answer(0, 0);
  assert.ok(runDailyGame.rejected.match(await h.answer(0, 2)));
  await answer.unwrap();
  assert.equal(h.view().attempt?.answers.length, 1);
});

test('late storage responses cannot restore a previous account or same-account obsolete session', async () => {
  const h = harness();
  await h.open();
  const pending = deferred<void>();
  const original = h.f.storage.getItem;
  h.f.storage.getItem = async (key) => { await pending.promise; return original(key); };
  const request = h.request('start');
  h.store.dispatch(setAuth(user('B')));
  assert.equal(h.view().attempt, null);
  pending.resolve();
  await assert.rejects(request.unwrap());
  assert.equal(h.view().attempt, null);
  h.f.storage.getItem = original;
  await h.open();
  assert.equal(h.view().attempt, null);
  const old = h.request('start');
  h.store.dispatch(clearAuth());
  h.store.dispatch(setAuth(user('B')));
  await assert.rejects(old.unwrap());
  assert.equal(h.view().attempt, null);
});

test('an active round accepts answers during package refresh and after its failure, and persists timeout once', async () => {
  const failing = deferred<DailyGameQuestionPackage>();
  const pending = deferred<DailyGameQuestionPackage>();
  let loads = 0;
  const h = harness(fixture(), (day) => [Promise.resolve(packageForDay(day)), failing.promise, pending.promise][loads++]);
  await h.open();
  const start = await h.request('start').unwrap();
  assert.ok(start);
  h.f.advance(45_000);
  const refresh = h.load();
  assert.equal(h.view().busy, false);
  assert.equal(remainingSeconds(h.view().attempt!, h.f.clock()), 15);
  await h.answer(0, 0).unwrap();
  failing.reject(new Error('network failed on foreground'));
  await assert.rejects(refresh.unwrap(), { message: 'network failed on foreground' });
  h.f.advance(400);
  assert.equal(h.view().hasError, false);
  await h.answer(1, 1).unwrap();
  const retry = h.load();
  h.f.advance(14_600);
  const beforeExpiry = h.f.writes();
  const expiry = h.request('expire');
  assert.ok(runDailyGame.rejected.match(await h.request('expire')));
  const completed = await expiry.unwrap();
  assert.equal(completed?.attempt.completedAt, start.attempt.deadlineAt);
  assert.equal(h.f.writes(), beforeExpiry + 1);
  assert.equal(h.view().busy, false);
  pending.resolve(packageForDay(DAY));
  await retry.unwrap();
  assert.deepEqual(h.view().attempt, completed?.attempt);
  assert.equal(h.f.writes(), beforeExpiry + 1);
});

test('the saved package restores the same deadline without a network response, including after timeout', async () => {
  const h = harness();
  await h.open();
  await h.request('start').unwrap();
  await h.answer(0, 0).unwrap();
  h.f.advance(30_000);
  const pending = deferred<DailyGameQuestionPackage>();
  const restarted = harness({ ...h.f, repository: createDailyGameRepository(h.f.storage, h.f.clock) }, () => pending.promise);
  const refresh = restarted.load();
  const saved = await restarted.restore().unwrap();
  assert.ok(saved);
  assert.equal(saved.questionPackage.copy.film, 'Dracula 3D');
  assert.equal(remainingSeconds(saved.attempt, h.f.clock()), 30);
  assert.equal(saved.attempt.answers.length, 1);
  assert.equal(restarted.view().busy, false);
  h.f.advance(30_000);
  const beforeExpiry = h.f.writes();
  const final = await restarted.restore().unwrap();
  assert.ok(final);
  assert.deepEqual(gameResult(final.attempt), { correct: 1, incorrect: 0, unanswered: 4 });
  assert.equal(h.f.writes(), beforeExpiry + 1);
  assert.deepEqual(await restarted.restore().unwrap(), final);
  pending.resolve(packageForDay(DAY));
  await refresh.unwrap();
  assert.equal(h.f.writes(), beforeExpiry + 1);
});

test('the new Istanbul day supersedes a pending older package and ignores its late success or error', async () => {
  for (const outcome of ['success', 'error']) {
    const old = deferred<DailyGameQuestionPackage>();
    const next = packageForDay('2026-11-19', 19766, 'Inspector Gadget 2');
    const h = harness(fixture(), (day) => day === DAY ? old.promise : Promise.resolve(next));
    h.f.advance(Date.parse('2026-11-18T20:59:55Z') - START);
    await h.restore().unwrap();
    const previous = h.load();
    h.f.advance(6_000);
    assert.equal((await h.load().unwrap()).questionPackage?.game.id, next.game.id);
    if (outcome === 'success') old.resolve(packageForDay(DAY));
    else old.reject(new Error('previous day request failed'));
    await assert.rejects(previous.unwrap());
    assert.equal(h.view().questionPackage?.game.id, next.game.id);
    assert.equal(h.view().hasError, false);
    assert.equal(h.store.getState().dailyGame.requestId, null);
  }
});

test('a round that starts before Istanbul midnight keeps its original package and full 60 seconds', async () => {
  const next = packageForDay('2026-11-19', 19766, 'Inspector Gadget 2');
  const h = harness(fixture(), async (day) => day === DAY ? packageForDay(day) : next);
  h.f.advance(Date.parse('2026-11-18T20:59:55Z') - START);
  await h.open();
  const started = await h.request('start').unwrap();
  assert.ok(started);
  h.f.advance(6_000);
  await h.load().unwrap();
  assert.equal(h.view().questionPackage?.game.id, started.questionPackage.game.id);
  assert.equal(remainingSeconds(h.view().attempt!, h.f.clock()), 54);
  assert.ok(runDailyGame.rejected.match(await h.request('start')));
  h.f.advance(53_999);
  assert.equal((await h.answer(0, 0).unwrap())?.attempt.day, DAY);
  h.f.advance(1);
  const completed = await h.request('expire').unwrap();
  assert.equal(completed?.attempt.completedAt, started.attempt.startedAt + 60_000);
  assert.equal(h.view(true).questionPackage?.game.id, started.questionPackage.game.id);
  assert.equal(h.view().attempt, null);
  assert.equal(h.view().questionPackage?.game.id, next.game.id);
  const newRound = await h.request('start').unwrap();
  assert.equal(newRound?.attempt.quizId, next.game.id);
  assert.equal(newRound?.attempt.answers.length, 0);
  const stale = await h.store.dispatch(runDailyGame({ ...h.session(), day: DAY, quizId: started.attempt.quizId,
    operation: 'answer', question: 0, option: 0 }));
  assert.ok(runDailyGame.rejected.match(stale));
  assert.deepEqual(await h.f.repository.load('A', DAY, started.attempt.quizId), completed?.attempt);
});

test('a start tapped just before midnight keeps the same timestamp when the pending action crosses midnight', async () => {
  const h = harness();
  const clickedAt = Date.parse('2026-11-18T20:59:59.999Z');
  h.f.advance(clickedAt - START);
  await h.open();
  const unsubscribe = h.store.subscribe(() => {
    if (h.store.getState().dailyGame.roundRequestId === null) return;
    unsubscribe();
    h.f.advance(1);
  });
  const round = await h.request('start').unwrap();
  assert.equal(istanbulDate(new Date(h.f.clock())), '2026-11-19');
  assert.equal(round?.attempt.startedAt, clickedAt);
  assert.equal(round?.attempt.deadlineAt, clickedAt + 60_000);
  assert.deepEqual(await h.f.repository.restoreRound('A'), round);
  assert.equal((await h.answer(0, 0).unwrap())?.attempt.day, DAY);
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
  const afterLegacy = await h.open();
  assert.equal(afterLegacy.questionPackage?.copy.film, 'Dracula 3D');
  assert.equal(h.view().attempt, null);
  const fresh = await h.request('start').unwrap();
  assert.equal(fresh?.attempt.quizId, dailyGamePackageId(day, 135812));
  assert.equal(fresh?.attempt.completedAt, null);
  await h.answer(0, 0).unwrap();
  h.store.dispatch(setAuth(user('B')));
  const b = await h.open();
  assert.deepEqual(b.questionPackage, afterLegacy.questionPackage);
  assert.equal(h.view().attempt, null);
  h.store.dispatch(setAuth(user('A')));
  assert.equal((await h.restore().unwrap())?.attempt.answers.length, 1);
  assert.equal(f.values.get(attemptStorageKey('A', day)), legacy);
});

test('a previously saved published result gains an offline package snapshot on its next successful load', async () => {
  const h = harness();
  const questionPackage = packageForDay(DAY);
  await h.f.repository.start('A', DAY, questionPackage.game.id);
  h.f.advance(60_000);
  await h.open();
  assert.equal(h.view().attempt?.completedAt, START + 60_000);
  const restarted = createDailyGameRepository(h.f.storage, h.f.clock);
  assert.deepEqual(await restarted.restoreRound('A'), { questionPackage, attempt: h.view().attempt });
});

test('an unavailable package and a request failure stay distinct and retry can recover', async () => {
  let response: 'missing' | 'error' | 'ready' = 'missing';
  const h = harness(fixture(), async (day) => {
    if (response === 'error') throw new Error('network');
    return response === 'ready' ? packageForDay(day) : null;
  });
  assert.equal((await h.open()).questionPackage, null);
  assert.equal(h.view().hasError, false);
  assert.ok(runDailyGame.rejected.match(await h.request('start')));
  response = 'error';
  await assert.rejects(h.load().unwrap(), { message: 'network' });
  assert.equal(h.view().hasError, true);
  response = 'ready';
  assert.equal((await h.load().unwrap()).questionPackage?.tmdbId, 135812);
  assert.equal(h.view().hasError, false);
});

test('the mobile parser applies the publication whitespace and option uniqueness rules', () => {
  const { day } = packageForDay('2026-12-02');
  const packageData = packageForDay(day);
  const question = packageData.copy.questions.actor;
  assert.throws(() => parseDailyGamePackage(packageData, '2026-12-03'));
  for (const options of [['A', 'A\t', 'B'], ['A', ' a\n', 'B'], ['A', '\t\n ', 'B']] as const) {
    question.options = [...options];
    assert.throws(() => parseDailyGamePackage(packageData, day));
  }
  question.options = [' A ', '\tB', 'C\n'];
  assert.equal(parseDailyGamePackage(packageData, day), packageData);
  question.prompt = '\t \n';
  assert.throws(() => parseDailyGamePackage(packageData, day));
});

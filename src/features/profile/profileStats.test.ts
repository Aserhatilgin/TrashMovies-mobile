import assert from 'node:assert/strict';
import test from 'node:test';
import { configureStore } from '@reduxjs/toolkit';
import type { User } from '@supabase/supabase-js';

import { clearAuth, setAuth } from '../../store/authSlice.ts';
import profileStats, { loadProfileStats } from '../../store/profileStatsSlice.ts';
import { parseGameProgress } from '../daily-game/scoredGame.ts';
import { levelPercent, parseProfileStats, successPercent, type ProfileStats } from './profileStats.ts';

const empty = { gamesPlayed: 0, correctAnswers: 0, totalQuestions: 0, watchedMovies: 0 };
const played = { gamesPlayed: 2, correctAnswers: 7, totalQuestions: 10, watchedMovies: 3 };

test('no games, zero correct answers and partial success are distinct', () => {
  assert.equal(successPercent(parseProfileStats(empty)), null);
  assert.equal(successPercent(parseProfileStats({ ...played, correctAnswers: 0 })), 0);
  assert.equal(successPercent(parseProfileStats(played)), 70);
  assert.equal(successPercent(parseProfileStats({ ...played, gamesPlayed: 3, totalQuestions: 15 })), 47);
});

test('invalid responses cannot appear as empty statistics', () => {
  for (const value of [null, {}, { ...empty, watchedMovies: -1 }, { ...played, correctAnswers: 11 },
    { ...played, totalQuestions: 0 }, { ...empty, totalQuestions: 5 }, { ...played, gamesPlayed: '2' }]) {
    assert.throws(() => parseProfileStats(value));
  }
});

test('level progress uses both server thresholds and fills the bar at the maximum', () => {
  const level = { level: 2, title: 'Çöp Meraklısı', levelThreshold: 200, nextLevelThreshold: 500 };
  const progress = (totalPoints: number) => parseGameProgress({ ...level, totalPoints, pointsToNextLevel: 500 - totalPoints });
  assert.equal(levelPercent(progress(200)), 0);
  assert.equal(levelPercent(progress(350)), 50);
  assert.equal(levelPercent(parseGameProgress({
    level: 7, title: 'Çöp Kralı', totalPoints: 5100, levelThreshold: 5000, nextLevelThreshold: null, pointsToNextLevel: 0,
  })), 100);
  assert.throws(() => progress(199));
  assert.throws(() => progress(500));
});

function account(id: string): User {
  return { id, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '' };
}

function harness(fetchProfileStats: (id: string) => Promise<ProfileStats>) {
  const store = configureStore({
    reducer: { profileStats },
    middleware: getDefaultMiddleware => getDefaultMiddleware({ thunk: { extraArgument: { fetchProfileStats } } }),
  });
  store.dispatch(setAuth(account('A')));
  return store;
}

test('a failed refresh clears stale values and retry restores the actual empty state', async () => {
  let calls = 0;
  const store = harness(async () => {
    calls++;
    if (calls === 2) throw new TypeError('Network request failed');
    return calls === 1 ? played : empty;
  });
  await store.dispatch(loadProfileStats('A')).unwrap();
  assert.deepEqual(store.getState().profileStats.stats, played);
  await store.dispatch(loadProfileStats('A'));
  assert.equal(store.getState().profileStats.hasError, true);
  assert.equal(store.getState().profileStats.stats, null);
  const retry = store.dispatch(loadProfileStats('A'));
  assert.ok(store.getState().profileStats.requestId);
  assert.equal(store.getState().profileStats.hasError, false);
  await retry.unwrap();
  assert.deepEqual(store.getState().profileStats.stats, empty);
});

test('an old response cannot cross accounts or restore data after logout', async () => {
  let release!: (stats: ProfileStats) => void;
  const late = new Promise<ProfileStats>(resolve => { release = resolve; });
  const store = harness(async id => id === 'A' ? late : empty);
  const request = store.dispatch(loadProfileStats('A'));
  store.dispatch(setAuth(account('B')));
  assert.equal(store.getState().profileStats.stats, null);
  await store.dispatch(loadProfileStats('B')).unwrap();
  release(played);
  await request;
  assert.deepEqual(store.getState().profileStats.stats, empty);
  store.dispatch(clearAuth());
  await store.dispatch(loadProfileStats('B'));
  assert.equal(store.getState().profileStats.stats, null);
  assert.equal(store.getState().profileStats.userId, null);
});

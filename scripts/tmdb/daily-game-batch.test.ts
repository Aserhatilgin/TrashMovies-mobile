import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { DailyGameQuestionPackage } from '../../src/features/daily-game/questionPackage.ts';
import {
  istanbulRangeDays, previewDailyGameBatch, publishDailyGameBatch, type ScheduledMovie,
} from './daily-game-batch.ts';
import { TmdbClient, TmdbRequestError } from './tmdb-client.ts';

const PROJECT = 'trashmovies';
const RANGE = { start: '2026-12-30', end: '2027-01-02' };
const DATES = istanbulRangeDays(RANGE.start, RANGE.end);
const movie: ScheduledMovie = {
  movieId: '476c6647-f510-4e99-9090-64f7f681f148', tmdbId: 13995, title: 'Calendar Film',
};
const data = {
  details: {
    id: movie.tmdbId, title: 'TMDB Film', release_date: '1990-12-14', original_language: 'en', runtime: 97,
  },
  credits: {
    id: movie.tmdbId,
    crew: [{ name: 'Director', job: 'Director' }],
    cast: [
      { name: 'Actor One', character: 'First Role' },
      { name: 'Actor Two', character: 'Second Role' },
      { name: 'Actor Three', character: 'Third Role' },
    ],
  },
};

const readCalendar = async () => movie;
const readTmdb = async () => data;

test('Istanbul date ranges are inclusive across calendar years and leap days', () => {
  assert.deepEqual(DATES, ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(istanbulRangeDays('2024-02-28', '2024-03-01'), ['2024-02-28', '2024-02-29', '2024-03-01']);
  assert.deepEqual(istanbulRangeDays('2026-12-31', '2026-12-31'), ['2026-12-31']);
  for (const [start, end] of [
    ['2026-12-31', '2026-12-30'], ['2026-02-29', '2026-03-01'],
    ['0000-12-31', '0001-01-01'], ['2026-12-31T00:00Z', '2027-01-01'],
  ]) {
    assert.throws(() => istanbulRangeDays(start, end), /Istanbul date range/);
  }
});

test('preview reports missing calendar, missing TMDB fields and invalid output by date', async () => {
  const readIds: number[] = [];
  const manifest = await previewDailyGameBatch(PROJECT, RANGE, async (day) => {
    if (day === DATES[1]) return null;
    if (day === DATES[2]) return { ...movie, tmdbId: 2 };
    if (day === DATES[3]) return { ...movie, tmdbId: 3 };
    return movie;
  }, async (tmdbId) => {
    readIds.push(tmdbId);
    if (tmdbId === 2) return { ...data, details: { ...data.details, id: 2, runtime: null }, credits: { ...data.credits, id: 2 } };
    if (tmdbId === 3) return { ...data, details: { ...data.details, id: 99 } };
    return data;
  });
  assert.deepEqual(new Set(readIds), new Set([movie.tmdbId, 2, 3]));
  assert.equal(readIds.length, 3);
  assert.equal(manifest.timeZone, 'Europe/Istanbul');
  assert.deepEqual(manifest.days.map(({ day, status }) => [day, status]), [
    [DATES[0], 'ready'], [DATES[1], 'missing_calendar'], [DATES[2], 'missing_tmdb_data'], [DATES[3], 'invalid_package'],
  ]);
  assert.equal(manifest.days[0].status, 'ready');
  assert.equal(manifest.days[0].package.game.questions.length, 5);
  assert.equal(manifest.days[0].package.copy.film, movie.title);
  assert.equal(manifest.days[2].status, 'missing_tmdb_data');
  assert.deepEqual(manifest.days[2].issues?.map(({ field }) => field), ['details.runtime']);
});

test('preview bounds concurrent TMDB work and retains date order after a request fails', async () => {
  let active = 0;
  let peak = 0;
  const manifest = await previewDailyGameBatch(PROJECT, RANGE,
    async (day) => ({ ...movie, tmdbId: DATES.indexOf(day) + 1 }),
    async (id) => {
      active++;
      peak = Math.max(peak, active);
      await delay(id === 1 ? 1 : 10);
      active--;
      if (id === 1) throw new TmdbRequestError('Temporary error.', 'unavailable');
      return { details: { ...data.details, id }, credits: { ...data.credits, id } };
    });
  assert.equal(peak, 3);
  assert.deepEqual(manifest.days.map(({ day }) => day), DATES);
  assert.deepEqual(manifest.days.map(({ status }) => status), ['tmdb_unavailable', 'ready', 'ready', 'ready']);
});

test('manifest validation rejects a wrong target, missing or duplicate dates, and invalid packages before reads or writes', async () => {
  const manifest = await previewDailyGameBatch(PROJECT, RANGE, readCalendar, readTmdb);
  const io = { readCalendar: test.mock.fn(readCalendar), isPublished: test.mock.fn(async () => false), publish: test.mock.fn(async () => true) };
  await assert.rejects(publishDailyGameBatch(manifest, 'other-project', io), /target project/);
  await assert.rejects(publishDailyGameBatch({ ...manifest, days: manifest.days.slice(0, -1) }, PROJECT, io), /entire date range/);
  const duplicate = { ...manifest, days: [manifest.days[0], manifest.days[0], ...manifest.days.slice(2)] };
  await assert.rejects(publishDailyGameBatch(duplicate, PROJECT, io), /no verified package for 2026-12-31/);
  const invalid = structuredClone(manifest);
  const last = invalid.days[3];
  assert.equal(last.status, 'ready');
  last.package.copy.questions.runtime.options[1] = last.package.copy.questions.runtime.options[0];
  await assert.rejects(publishDailyGameBatch(invalid, PROJECT, io), /Invalid manifest package for 2027-01-02/);
  const incomplete = await previewDailyGameBatch(PROJECT, RANGE, async (day) => day === DATES[3] ? null : movie, readTmdb);
  await assert.rejects(publishDailyGameBatch(incomplete, PROJECT, io), /no verified package for 2027-01-02/);
  assert.equal(io.readCalendar.mock.callCount(), 0);
  assert.equal(io.isPublished.mock.callCount(), 0);
  assert.equal(io.publish.mock.callCount(), 0);
});

test('publication skips existing records, rechecks calendar identity, survives partial failure and resumes unchanged from the same manifest', async () => {
  const manifest = await previewDailyGameBatch(PROJECT, RANGE, readCalendar, readTmdb);
  const fromDisk: unknown = JSON.parse(JSON.stringify(manifest));
  const existing = new Map<string, DailyGameQuestionPackage | 'previous'>([[DATES[0], 'previous']]);
  let recovered = false;
  const writes: string[] = [];
  const io = {
    async isPublished(day: string) { return existing.has(day); },
    async readCalendar(day: string) {
      return day === DATES[1] && !recovered ? { ...movie, movieId: 'e1454ce7-dc12-41c1-97ac-754feb6517cf' } : movie;
    },
    async publish(day: string, game: DailyGameQuestionPackage) {
      writes.push(day);
      if (day === DATES[2] && !recovered) throw new Error('Network failure');
      existing.set(day, game);
      return true;
    },
  };
  assert.deepEqual((await publishDailyGameBatch(fromDisk, PROJECT, io)).map(({ status }) => status),
    ['already_published', 'calendar_changed', 'publish_failed', 'published']);
  assert.deepEqual(writes, [DATES[2], DATES[3]]);
  recovered = true;
  assert.deepEqual((await publishDailyGameBatch(fromDisk, PROJECT, io)).map(({ status }) => status),
    ['already_published', 'published', 'published', 'already_published']);
  assert.deepEqual(writes, [DATES[2], DATES[3], DATES[1], DATES[2]]);
  assert.equal(existing.get(DATES[0]), 'previous');
  for (const entry of manifest.days.slice(1)) {
    assert.equal(entry.status, 'ready');
    assert.deepEqual(existing.get(entry.day), entry.package);
  }
});

test('a concurrent insert or an ambiguous write response is safely skipped on rerun', async () => {
  const manifest = await previewDailyGameBatch(PROJECT, RANGE, readCalendar, readTmdb);
  const stored = new Set<string>();
  const io = {
    readCalendar,
    isPublished: async (day: string) => stored.has(day),
    publish: test.mock.fn(async (day: string) => {
      stored.add(day);
      if (day === DATES[0]) throw new Error('Response dropped after commit');
      return day !== DATES[1];
    }),
  };
  assert.deepEqual((await publishDailyGameBatch(manifest, PROJECT, io)).map(({ status }) => status),
    ['publish_failed', 'already_published', 'published', 'published']);
  const retry = await publishDailyGameBatch(manifest, PROJECT, io);
  assert.ok(retry.every(({ status }) => status === 'already_published'));
  assert.equal(io.publish.mock.callCount(), DATES.length);
});

test('TMDB retries temporary responses with a bounded budget and stops on missing data', async (context) => {
  let attempt = 0;
  let behavior: 'recover' | 'unavailable' | 'missing' | 'wait_too_long' = 'recover';
  const fetch = context.mock.method(globalThis, 'fetch', async () => {
    attempt++;
    if (behavior === 'missing') return new Response(null, { status: 404 });
    if (behavior === 'wait_too_long') return new Response(null, { status: 429, headers: { 'Retry-After': '3600' } });
    if (behavior === 'recover' && attempt === 3) {
      return Response.json({ id: movie.tmdbId, crew: [], cast: [] });
    }
    if (behavior === 'recover' && attempt === 1) throw new TypeError('Network failure');
    return new Response(null, { status: 503, headers: { 'Retry-After': '0.001' } });
  });
  const client = new TmdbClient('test-token');
  assert.equal((await client.fetchMovieCredits(movie.tmdbId)).id, movie.tmdbId);
  assert.equal(fetch.mock.callCount(), 3);
  behavior = 'unavailable';
  await assert.rejects(client.fetchMovieCredits(movie.tmdbId), { reason: 'unavailable' });
  assert.equal(fetch.mock.callCount(), 6);
  behavior = 'missing';
  await assert.rejects(client.fetchMovieCredits(movie.tmdbId), { reason: 'missing_data' });
  assert.equal(fetch.mock.callCount(), 7);
  behavior = 'wait_too_long';
  await assert.rejects(client.fetchMovieCredits(movie.tmdbId), { reason: 'unavailable' });
  assert.equal(fetch.mock.callCount(), 8);
});

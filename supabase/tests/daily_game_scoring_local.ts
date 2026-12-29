import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { DAILY_GAME } from '../../src/features/daily-game/model.ts';
import { dailyGamePackageId } from '../../src/features/daily-game/questionPackage.ts';
import { localDailyDatabase, psqlArgs, quote } from './localDailyMovies.ts';

const legacyDay = '2040-05-18';
const day = '2040-05-19';
const tomorrow = '2040-05-20';
const dates = [legacyDay, day, tomorrow];
const preCutover = legacyDay + 'T12:00:00+03:00';
const startTime = day + 'T12:00:00+03:00';
const deadline = day + 'T12:01:00+03:00';
const users = Array.from({ length: 10 }, () => randomUUID());
const [alice, bob, racer, finalRacer, traveler, reconnecting, stranger, waiter, abandoned, paused] = users;
const movies = dates.map(() => randomUUID());
const fixtureTitle = 'TrashMovies scoring fixture';
const questionKeys = DAILY_GAME.questions.map(({ id }) => id);

function localTarget() {
  const [mode, a, b, c] = process.argv.slice(2);
  if (mode === '--docker') {
    const { container } = localDailyDatabase(a);
    return { command: 'docker', args: ['--context', 'desktop-linux', 'exec', '-i', container!, ...psqlArgs], native: false };
  }
  assert.equal(mode, '--socket', 'Use --socket PSQL SOCKET_DIR PORT or --docker DISPOSABLE_CONTAINER.');
  assert.ok(a && b && c && isAbsolute(a) && /^\d{4,5}$/.test(c) && Number(c) <= 65535);
  const socket = realpathSync(b);
  const root = dirname(socket);
  assert.match(socket, /^\/(?:private\/)?tmp\/trashmovies-dailygame-pg-[a-zA-Z0-9]+\/socket$/);
  assert.ok(existsSync(join(root, '.trashmovies-dailygame-test-owner')), 'requires an explicitly marked disposable cluster');
  assert.ok(statSync(join(socket, '.s.PGSQL.' + c)).isSocket());
  return {
    command: a,
    args: ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', socket, '-p', c, '-U', 'postgres', '-d', 'trashmovies_daily_game_test'],
    native: true,
  };
}

const target = localTarget();
const environment = { ...process.env };
for (const key of Object.keys(environment)) {
  if (key.startsWith('PG')) delete environment[key];
}
function sql(query: string): string {
  return execFileSync(target.command, target.args, {
    input: query, encoding: 'utf8', env: environment, timeout: 20000,
    maxBuffer: 2 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
}

const time = (now: string, advances = false) => `set local "trashmovies.test_now" = ${quote(now)};
  set local "trashmovies.test_advances" = '${advances ? 'yes' : 'no'}';`;
const auth = (user: string, now: string, advances = false) =>
  `${time(now, advances)} set local role authenticated; set local "request.jwt.claim.sub" = ${quote(user)};`;
const owner = (now: string, query: string) => sql(`begin; ${time(now)} ${query} commit;`);
const start = (user: string, expectedDay = day) =>
  `public.start_daily_game(${quote(expectedDay)}, ${quote(user)})`;
const state = (id?: string) => `public.get_daily_game_state(${id ? quote(id) : ''})`;
const sync = (id: string) => `public.sync_daily_game_attempt(${quote(id)})`;
const answer = (id: string, question: string, option: number, request = randomUUID()) =>
  `public.submit_daily_game_answer(${quote(id)}, ${quote(question)}, ${option}, ${quote(request)})`;

interface GameResponse {
  status: string;
  film?: string;
  availability?: string;
  attemptId: string;
  playDay: string;
  startedAt: string;
  deadlineAt: string;
  finishedAt?: string;
  finishReason?: string;
  answerStatus?: string;
  points?: number;
  correct?: number;
  incorrect?: number;
  unanswered?: number;
  answeredCount?: number;
  question?: { questionId: string; position: number };
  review?: { selectedOption: number | null; correctOption: number; explanation: string }[];
}
interface Progress {
  totalPoints: number;
  level: number;
  title: string;
  pointsToNextLevel: number;
  nextLevelThreshold: number | null;
  history: { attemptId: string; playDay: string; points: number; awardedAt: string }[];
}
function request<T = GameResponse>(user: string, now: string, expression: string): T {
  return JSON.parse(sql(`begin; ${auth(user, now)} select coalesce(${expression}, 'null'::jsonb); commit;`)) as T;
}
function noKey(response: GameResponse): void {
  assert.doesNotMatch(JSON.stringify(response), /"(?:correctOption|explanation|review|correct|points)"/);
}
function counts(id: string): string {
  return sql(`select (select count(*) from game_private.game_attempt_answers where attempt_id = ${quote(id)}),
    count(*), coalesce(sum(points), 0) from game_private.game_score_ledger where attempt_id = ${quote(id)};`);
}
function score(user: string, now = deadline): Progress {
  return request<Progress>(user, now, 'public.get_my_game_progress()');
}
function play(user: string, expectedDay: string, now: string): GameResponse {
  const active = request(user, now, start(user, expectedDay));
  const replies = DAILY_GAME.questions.map(({ id, correctOption }) => request(user, now, answer(active.attemptId, id, correctOption)));
  for (const row of replies.slice(0, -1)) noKey(row);
  return replies.at(-1)!;
}
function seed() {
  return dates.map((scheduled, i) => {
    const tmdb = 8_820_500_000 + i;
    const copy = { prompt: 'Fixture question', options: ['Alpha', 'Beta', 'Gamma'], explanation: 'Fixture explanation' };
    const packet = {
      day: scheduled, tmdbId: tmdb,
      game: { id: dailyGamePackageId(scheduled, tmdb), durationMs: 60_000, answerLockMs: 350, questions: DAILY_GAME.questions },
      copy: { film: fixtureTitle, questions: Object.fromEntries(questionKeys.map(key => [key, copy])) },
    };
    return `insert into public.movies (id, tmdb_id, title, original_title, overview, poster_path)
      values (${quote(movies[i])}, ${tmdb}, ${quote(fixtureTitle)}, ${quote(fixtureTitle)}, 'Synthetic fixture', '/fixture.jpg');
      insert into public.daily_movies (scheduled_date, movie_id) values (${quote(scheduled)}, ${quote(movies[i])});
      select public.publish_daily_game_package(${quote(scheduled)}, ${quote(JSON.stringify(packet))}::jsonb);`;
  }).join('\n');
}

function session() {
  const name = 'tm_scoring_' + randomUUID();
  const child = spawn(target.command, target.args, { env: environment });
  let output = '', error = '';
  child.stdout.on('data', (data: Buffer) => { output += data.toString(); });
  child.stderr.on('data', (data: Buffer) => { error += data.toString(); });
  child.stdin.on('error', () => undefined);
  const done = new Promise<{ code: number | null; output: string; error: string }>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output: output.trim(), error }));
  });
  return { name, child, done, output: () => output };
}

async function until(condition: () => boolean, description: string) {
  const limit = Date.now() + 8000;
  while (!condition()) {
    assert.ok(Date.now() < limit, description);
    await delay(25);
  }
}

async function race(aSql: string, bSql: string): Promise<[GameResponse, GameResponse]> {
  const a = session(), b = session();
  try {
    a.child.stdin.write(`set application_name = ${quote(a.name)}; begin; set local statement_timeout = '12s'; ${aSql}\n`);
    await until(() => a.output().includes('attemptId'), 'first connection did not reach the lock');
    b.child.stdin.end(`set application_name = ${quote(b.name)}; begin; set local statement_timeout = '12s'; ${bSql} commit;\n`);
    await until(() => sql(`select exists (
      select 1 from pg_stat_activity b where b.application_name = ${quote(b.name)}
        and (select pid from pg_stat_activity where application_name = ${quote(a.name)}) = any(pg_blocking_pids(b.pid))
    );`) === 't', 'PostgreSQL did not observe the second connection waiting on the first');
    await delay(60);
    a.child.stdin.end('commit;\n');
    const [first, second] = await Promise.all([a.done, b.done]);
    assert.equal(first.code, 0, first.error);
    assert.equal(second.code, 0, second.error);
    return [JSON.parse(first.output) as GameResponse, JSON.parse(second.output) as GameResponse];
  } finally {
    if (!a.child.stdin.writableEnded) a.child.stdin.end('rollback;\n');
    if (!b.child.stdin.writableEnded) b.child.stdin.end('rollback;\n');
    await Promise.allSettled([a.done, b.done]);
  }
}

test('server daily game scoring on a disposable PostgreSQL database', async t => {
  assert.ok(Number(sql("select current_setting('server_version_num');")) >= 170000);
  if (target.native) assert.equal(sql("select current_database(), current_setting('listen_addresses') = '';"), 'trashmovies_daily_game_test|t');
  assert.equal(sql("select count(*) from game_private.game_rule_versions where first_scored_day is null and legacy_cutoff_day is null and not starts_paused;"), '1');
  assert.equal(sql('select count(*) from game_private.game_attempts;'), '0');
  assert.equal(sql(`select count(*) from public.daily_movies where scheduled_date in (${dates.map(quote).join(',')});`), '0');

  try {
    sql(`begin;
      insert into auth.users (id) values ${users.map(id => '(' + quote(id) + ')').join(',')};
      ${seed()}
      create or replace function game_private.clock_now() returns timestamptz language sql volatile set search_path = ''
      as $$ select
        coalesce(nullif(current_setting('trashmovies.test_now', true), '')::timestamptz, clock_timestamp())
        + case when current_setting('trashmovies.test_advances', true) = 'yes'
            then clock_timestamp() - statement_timestamp() else interval '0' end $$;
      create or replace function game_private.request_time() returns timestamptz language sql stable set search_path = ''
      as $$ select coalesce(nullif(current_setting('trashmovies.test_now', true), '')::timestamptz, statement_timestamp()) $$;
      commit;`);

    await t.test('legacy contract holds until a separately committed future cutoff; no pre-cutoff progress', () => {
      const old = `public.get_today_daily_game(${quote(legacyDay)})`;
      const legacy = request<Record<string, unknown>>(alice, preCutover, old);
      assert.match(JSON.stringify(legacy), /correctOption/);
      assert.equal(request(alice, preCutover, start(alice, legacyDay)).availability, 'legacy');
      assert.equal(request(alice, preCutover, `public.get_today_daily_game(${quote(day)})`), null);
      const cutoff = `select game_private.schedule_daily_game_legacy_cutoff(${quote(day)});`;
      const activation = `select game_private.schedule_daily_game_scoring(${quote(day)});`;
      assert.throws(() => owner(preCutover, activation), /Commit the legacy cutoff/);
      assert.throws(() => owner(preCutover, cutoff + activation), /Commit the legacy cutoff/);
      assert.throws(() => owner(startTime, cutoff), /future Istanbul date/);
      owner(preCutover, cutoff);
      assert.equal(request(alice, startTime, `public.get_today_daily_game(${quote(day)})`), null);
      assert.equal(request(alice, startTime, start(alice)).availability, 'activation_pending');
      owner(preCutover, activation);
      assert.throws(() => owner(preCutover, cutoff), /already scheduled/);
      assert.throws(() => owner(preCutover, activation), /already scheduled/);
      assert.deepEqual(request(alice, preCutover, old), legacy);
      const lobby = request(alice, startTime, state());
      assert.equal(lobby.status, 'ready');
      assert.equal(lobby.availability, 'ready');
      assert.equal(lobby.question, undefined);
      noKey(lobby);
      assert.equal(request(alice, '2040-05-21T12:00:00+03:00', state()).availability, 'package_missing');
    });

    let aliceResult: GameResponse;
    await t.test('five correct answers yield an immediate complete review and exactly one 100-point record', () => {
      aliceResult = play(alice, day, startTime);
      assert.deepEqual([aliceResult.status, aliceResult.points, aliceResult.correct, aliceResult.incorrect, aliceResult.unanswered],
        ['completed', 100, 5, 0, 0]);
      assert.deepEqual(aliceResult.review?.map(r => r.correctOption), DAILY_GAME.questions.map(q => q.correctOption));
      assert.ok(aliceResult.review?.every(r => r.explanation === 'Fixture explanation' && r.selectedOption === r.correctOption));
      assert.equal(counts(aliceResult.attemptId), '5|1|100');
      assert.deepEqual(request(alice, startTime, state(aliceResult.attemptId)), (({ answerStatus: _status, ...rest }) => rest)(aliceResult));
      assert.equal(request(alice, startTime, start(alice)).attemptId, aliceResult.attemptId);
    });

    await t.test('last instant is accepted, exact deadline closes with wrong and blank scoring zero', () => {
      const attempt = request(bob, startTime, start(bob));
      assert.equal(Date.parse(attempt.deadlineAt) - Date.parse(attempt.startedAt), 60000);
      assert.equal(request(bob, startTime, answer(attempt.attemptId, 'director', 2)).answerStatus, 'accepted');
      assert.equal(request(bob, day + 'T12:00:59.999+03:00', answer(attempt.attemptId, 'actor', 1)).answerStatus, 'accepted');
      const pending = request(bob, deadline, state(attempt.attemptId));
      assert.equal(pending.status, 'expired_pending');
      noKey(pending);
      assert.equal(counts(attempt.attemptId), '2|0|0', 'read-only status cannot settle an attempt');
      const closed = request(bob, deadline, answer(attempt.attemptId, 'decade', 0));
      assert.deepEqual([closed.status, closed.answerStatus, closed.points, closed.correct, closed.incorrect, closed.unanswered],
        ['completed', 'closed', 20, 1, 1, 3]);
      assert.equal(Date.parse(closed.finishedAt!), Date.parse(deadline));
      assert.deepEqual(closed.review?.map(r => r.selectedOption), [2, 1, null, null, null]);
      assert.equal(counts(attempt.attemptId), '2|1|20');
    });

    await t.test('different accounts and unauthorized roles cannot read, submit or operate private state', () => {
      const missing = request(bob, startTime, state(randomUUID()));
      for (const expression of [state(aliceResult.attemptId), sync(aliceResult.attemptId), answer(aliceResult.attemptId, 'director', 0)]) {
        assert.deepEqual(request(bob, startTime, expression), missing);
      }
      assert.throws(() => request(bob, startTime, start(alice)), /Authentication identity mismatch/);
      for (const rpc of ['get_daily_game_state', 'sync_daily_game_attempt', 'get_my_game_progress']) {
        assert.throws(() => request(bob, startTime, `public.${rpc}(p_expected_user_id => ${quote(alice)})`),
          /Authentication identity mismatch/);
      }
      assert.throws(() => sql('begin; set local role anon; select public.get_daily_game_state(); rollback;'), /permission denied/);
      assert.throws(() => sql('begin; set local role authenticated; select public.get_my_game_progress(); rollback;'), /Authentication required/);
      for (const table of ['game_rule_versions', 'game_attempts', 'game_attempt_answers', 'game_score_ledger']) {
        assert.equal(sql(`select relrowsecurity from pg_class where oid = 'game_private.${table}'::regclass;`), 't');
        for (const role of ['anon', 'authenticated', 'service_role']) {
          assert.equal(sql(`select has_table_privilege('${role}', 'game_private.${table}', 'SELECT,INSERT,UPDATE,DELETE');`), 'f');
        }
      }
      for (const role of ['authenticated', 'service_role']) {
        assert.throws(() => sql(`begin; set local role ${role}; select game_private.settle_expired_daily_games(); rollback;`), /permission denied/);
        assert.throws(() => sql(`begin; set local role ${role}; select game_private.schedule_daily_game_scoring('${tomorrow}'); rollback;`), /permission denied/);
      }
      assert.equal(sql("select has_function_privilege('service_role', 'public.publish_daily_game_package(date,jsonb)', 'EXECUTE');"), 't');
      assert.equal(sql(`begin read only; ${auth(stranger, startTime)} select public.get_daily_game_state() ->> 'status'; commit;`), 'ready');
    });

    await t.test('real simultaneous starts share a round and competing selections preserve the first', async () => {
      const open = `${auth(racer, startTime)} select ${start(racer)};`;
      const [a, b] = await race(open, open);
      assert.equal(a.attemptId, b.attemptId);
      assert.equal(a.deadlineAt, b.deadlineAt);
      const [winner, loser] = await race(
        `${auth(racer, startTime)} select ${answer(a.attemptId, 'director', 0)};`,
        `${auth(racer, startTime)} select ${answer(a.attemptId, 'director', 2)};`,
      );
      assert.equal(winner.answerStatus, 'accepted');
      assert.equal(loser.answerStatus, 'stale_question');
      assert.equal(loser.answeredCount, 1);
      noKey(loser);
      const finished = request(racer, deadline, sync(a.attemptId));
      assert.equal(finished.review?.[0].selectedOption, 0);
      assert.equal(counts(a.attemptId), '1|1|20');
    });

    await t.test('lost start and answer acknowledgements reconcile from a new connection', () => {
      request(reconnecting, startTime, start(reconnecting));
      const replay = request(reconnecting, startTime, start(reconnecting));
      const requestId = randomUUID();
      const send = answer(replay.attemptId, 'director', 0, requestId);
      request(reconnecting, startTime, send);
      assert.equal(request(reconnecting, startTime, state(replay.attemptId)).question?.questionId, 'actor');
      assert.equal(request(reconnecting, startTime, answer(replay.attemptId, 'director', 1, requestId)).answerStatus, 'request_conflict');
      const settled = request(reconnecting, deadline, send);
      assert.equal(settled.answerStatus, 'accepted');
      assert.equal(settled.points, 20);
      assert.equal(request(reconnecting, deadline, sync(replay.attemptId)).points, 20);
      assert.equal(counts(replay.attemptId), '1|1|20');
    });

    await t.test('fifth-answer rollback removes its answer and award, then competing finalizers keep one result', async () => {
      const attempt = request(finalRacer, startTime, start(finalRacer));
      for (const q of DAILY_GAME.questions.slice(0, 4)) {
        assert.equal(request(finalRacer, startTime, answer(attempt.attemptId, q.id, q.correctOption)).answerStatus, 'accepted');
      }
      const fifth = answer(attempt.attemptId, 'runtime', 1);
      assert.equal(sql(`begin; ${auth(finalRacer, startTime)} select ${fifth} ->> 'points'; rollback;`), '100');
      assert.equal(counts(attempt.attemptId), '4|0|0');
      const [answered, timeout] = await race(
        `${auth(finalRacer, day + 'T12:00:59.999+03:00')} select ${fifth};`,
        `${auth(finalRacer, deadline)} select ${sync(attempt.attemptId)};`,
      );
      assert.equal(answered.points, 100);
      assert.equal(answered.finishReason, 'answered_all');
      assert.equal(timeout.finishReason, 'answered_all');
      assert.equal(timeout.finishedAt, answered.finishedAt);
      assert.equal(timeout.points, 100);
      assert.equal(counts(attempt.attemptId), '5|1|100');
    });

    await t.test('a real lock wait crossing deadline cannot accept an otherwise valid answer', async () => {
      const attempt = request(waiter, startTime, start(waiter));
      const [first, late] = await race(
        `${auth(waiter, startTime)} select ${sync(attempt.attemptId)};`,
        `${auth(waiter, day + 'T12:00:59.980+03:00', true)} select ${answer(attempt.attemptId, 'director', 0)};`,
      );
      assert.equal(first.status, 'active');
      assert.deepEqual([late.status, late.answerStatus, late.points, late.unanswered], ['completed', 'closed', 0, 5]);
      assert.equal(counts(attempt.attemptId), '0|1|0');
    });

    await t.test('midnight preserves the original day, 60-second deadline and retry identity', () => {
      const beforeMidnight = day + 'T23:59:45+03:00';
      const afterMidnight = tomorrow + 'T00:00:05+03:00';
      const expiry = tomorrow + 'T00:00:45+03:00';
      const old = request(traveler, beforeMidnight, start(traveler));
      assert.equal(Date.parse(old.deadlineAt), Date.parse(expiry));
      assert.equal(request(traveler, afterMidnight, start(traveler)).attemptId, old.attemptId);
      assert.equal(request(traveler, afterMidnight, start(traveler, tomorrow)).attemptId, old.attemptId);
      assert.equal(request(stranger, afterMidnight, start(stranger)).status, 'day_changed');
      request(traveler, afterMidnight, answer(old.attemptId, 'director', 0));
      assert.equal(request(traveler, expiry, sync(old.attemptId)).playDay, day);
      assert.deepEqual(score(traveler, expiry).history.map(r => [r.playDay, r.points]), [[day, 20]]);
      const next = request(traveler, expiry, start(traveler, tomorrow));
      assert.notEqual(next.attemptId, old.attemptId);
      assert.equal(next.playDay, tomorrow);
    });

    await t.test('empty score, exact levels, shared total and chronological cursor', () => {
      const nextTime = tomorrow + 'T12:00:00+03:00';
      const empty = score(stranger, nextTime);
      assert.deepEqual([empty.totalPoints, empty.level, empty.title, empty.pointsToNextLevel], [0, 1, 'Çaylak', 200]);
      assert.equal(play(alice, tomorrow, nextTime).points, 100);
      const top = request<Progress>(alice, nextTime, 'public.get_my_game_progress(p_limit => 1)');
      assert.deepEqual([top.totalPoints, top.level, top.title, top.pointsToNextLevel], [200, 2, 'Çöp Meraklısı', 300]);
      const cursor = top.history[0];
      const prior = request<Progress>(alice, nextTime,
        `public.get_my_game_progress(${quote(cursor.awardedAt)}, ${quote(cursor.attemptId)}, 1)`);
      assert.deepEqual(prior.history.map(r => [r.playDay, r.points]), [[day, 100]]);
      const levels = [0, 200, 500, 1000, 1800, 3000, 5000];
      const labels = ['Çaylak', 'Çöp Meraklısı', 'Çöp Avcısı', 'Çöp Uzmanı', 'Çöp Gurmesi', 'Çöp Koleksiyoncusu', 'Çöp Kralı'];
      for (const [index, threshold] of levels.entries()) {
        const level = JSON.parse(sql(`select game_private.level_for_points(${threshold});`)) as Progress;
        assert.deepEqual([level.level, level.title, level.nextLevelThreshold, level.pointsToNextLevel],
          [index + 1, labels[index], levels[index + 1] ?? null, (levels[index + 1] ?? threshold) - threshold]);
        if (index > 0) assert.equal(sql(`select game_private.level_for_points(${threshold - 1}) ->> 'level';`), String(index));
      }
    });

    await t.test('history pages and reviews expose only the caller’s completed games without awarding points', () => {
      const now = tomorrow + 'T12:30:00+03:00';
      const history = (user: string, args = '') => request<{
        items: (Progress['history'][number] & {
          film: string; gameKey: string; correct: number; incorrect: number; unanswered: number;
        })[];
        hasMore: boolean;
      }>(user, now, `public.get_my_game_history(${quote(user)}${args})`);
      const result = (user: string, id: string) =>
        request(user, now, `public.get_my_game_result(${quote(user)}, ${quote(id)})`);
      assert.deepEqual(history(stranger), { items: [], hasMore: false });
      const first = history(alice, ', p_limit => 1');
      assert.equal(first.hasMore, true);
      assert.equal(first.items.length, 1);
      const cursor = first.items[0];
      assert.deepEqual([cursor.playDay, cursor.gameKey, cursor.points], [tomorrow, 'daily_game', 100]);
      const second = history(alice, `, ${quote(cursor.awardedAt)}, ${quote(cursor.attemptId)}, 1`);
      assert.equal(second.hasMore, false);
      assert.deepEqual(second.items.map(item => item.attemptId), [aliceResult.attemptId]);
      assert.equal(second.items[0].film, aliceResult.film);
      assert.doesNotMatch(JSON.stringify(first), /"(?:correctOption|explanation|review|selectedOption|options|prompt)"/);
      const partial = history(bob).items[0];
      assert.deepEqual([partial.correct, partial.incorrect, partial.unanswered, partial.points], [1, 1, 3, 20]);
      assert.equal(history(waiter).items[0].points, 0);
      const travel = history(traveler);
      assert.deepEqual(travel.items.map(item => item.playDay), [day]);
      const active = request(traveler, now, state());
      assert.equal(result(traveler, active.attemptId).status, 'not_found');
      assert.equal(result(bob, aliceResult.attemptId).status, 'not_found');
      assert.equal(result(alice, randomUUID()).status, 'not_found');
      assert.deepEqual(result(alice, aliceResult.attemptId).review, aliceResult.review);
      assert.equal(result(alice, aliceResult.attemptId).points, 100);
      assert.equal(counts(aliceResult.attemptId), '5|1|100');
      assert.throws(() => history(alice, ', p_limit => 51'), /Invalid game history pagination/);
      assert.throws(() => history(alice, `, ${quote(cursor.awardedAt)}`), /Invalid game history pagination/);
      for (const expression of [`public.get_my_game_history(${quote(alice)})`,
        `public.get_my_game_result(${quote(alice)}, ${quote(aliceResult.attemptId)})`]) {
        assert.throws(() => request(bob, now, expression), /identity mismatch/);
        assert.equal(sql(`begin read only; ${auth(alice, now)} select ${expression} is not null; commit;`), 't');
        for (const role of ['anon', 'service_role']) {
          assert.throws(() => sql(`begin; set local role ${role}; select ${expression}; rollback;`), /permission denied/);
        }
      }
    });

    await t.test('profile counts finalized games, blank questions and watched movies for the caller only', () => {
      const now = tomorrow + 'T13:00:00+03:00';
      const stats = (user: string) => request(user, now, `public.get_my_profile_stats(${quote(user)})`);
      const empty = { gamesPlayed: 0, correctAnswers: 0, totalQuestions: 0, watchedMovies: 0 };
      assert.deepEqual(stats(stranger), empty);
      sql(`insert into public.user_movie_interactions (user_id, movie_id, saved_at, watched_at) values
        (${quote(alice)}, ${quote(movies[0])}, now(), now()),
        (${quote(alice)}, ${quote(movies[1])}, now(), null),
        (${quote(bob)}, ${quote(movies[0])}, null, now()),
        (${quote(bob)}, ${quote(movies[1])}, null, now());`);
      assert.deepEqual(stats(alice), { gamesPlayed: 2, correctAnswers: 10, totalQuestions: 10, watchedMovies: 1 });
      assert.deepEqual(stats(bob), { gamesPlayed: 1, correctAnswers: 1, totalQuestions: 5, watchedMovies: 2 });
      const active = request(stranger, now, start(stranger, tomorrow));
      assert.deepEqual(stats(stranger), empty);
      request(stranger, tomorrow + 'T13:01:01+03:00', sync(active.attemptId));
      assert.deepEqual(stats(stranger), { ...empty, gamesPlayed: 1, totalQuestions: 5 });
      assert.throws(() => request(bob, now, `public.get_my_profile_stats(${quote(alice)})`), /identity mismatch/);
      assert.throws(() => sql('begin; set local role authenticated; select public.get_my_profile_stats(null); rollback;'),
        /Authentication required/);
      for (const role of ['anon', 'service_role']) {
        assert.throws(() => sql(`begin; set local role ${role}; select public.get_my_profile_stats(null); rollback;`),
          /permission denied/);
      }
      assert.equal(sql(`begin read only; ${auth(bob, now)}
        select public.get_my_profile_stats(${quote(bob)}) ->> 'totalQuestions'; commit;`), '5');
    });

    await t.test('paused starts leave existing rounds and the legacy cutoff intact; worker settles abandoned rounds', () => {
      const nextTime = tomorrow + 'T15:00:00+03:00';
      const dueTime = tomorrow + 'T15:01:01+03:00';
      const abandonedAttempt = request(abandoned, nextTime, start(abandoned, tomorrow));
      request(abandoned, nextTime, answer(abandonedAttempt.attemptId, 'director', 0));
      owner(nextTime, 'select game_private.set_daily_game_starts_paused(true);');
      assert.equal(request(paused, nextTime, start(paused, tomorrow)).availability, 'paused');
      assert.equal(request(paused, nextTime, `public.get_today_daily_game(${quote(tomorrow)})`), null);
      assert.equal(request(abandoned, nextTime, start(abandoned, tomorrow)).attemptId, abandonedAttempt.attemptId);
      assert.ok(Number(owner(dueTime, 'select game_private.settle_expired_daily_games(100);')) >= 1);
      assert.equal(owner(dueTime, 'select game_private.settle_expired_daily_games(100);'), '0');
      assert.equal(counts(abandonedAttempt.attemptId), '1|1|20');
    });
  } finally {
    sql(`begin;
      delete from auth.users where id in (${users.map(quote).join(',')});
      delete from public.daily_game_packages where movie_id in (${movies.map(quote).join(',')});
      delete from public.daily_movies where movie_id in (${movies.map(quote).join(',')});
      delete from public.movies where id in (${movies.map(quote).join(',')});
      update game_private.game_rule_versions
        set legacy_cutoff_day = null, legacy_cutoff_xid = null, first_scored_day = null, starts_paused = false
        where game_key = 'daily_game' and version = 1;
      create or replace function game_private.clock_now() returns timestamptz language sql volatile set search_path = ''
      as $$ select pg_catalog.clock_timestamp() $$;
      create or replace function game_private.request_time() returns timestamptz language sql stable set search_path = ''
      as $$ select pg_catalog.statement_timestamp() $$;
      commit;`);
  }
});

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { DAILY_GAME } from '../../src/features/daily-game/model.ts';
import { dailyGamePackageId, parseDailyGamePackage, type DailyGameQuestionPackage } from '../../src/features/daily-game/questionPackage.ts';
import { localDailyDatabase, psqlArgs, quote } from './localDailyMovies.ts';

const { sql, container } = localDailyDatabase(process.argv[2]);
const today = sql("select (statement_timestamp() at time zone 'Europe/Istanbul')::date;");
const tmdbId = 5_000_000_000 + randomInt(1_000_000);
const movieId = randomUUID();
const title = 'Published film title';

function packet(day: string, options: [string, string, string], correctOption: 0 | 1 | 2): DailyGameQuestionPackage {
  const [director, actor, decade, language, runtime] = DAILY_GAME.questions;
  const copy = { prompt: 'Question', options, explanation: 'Explanation' };
  return {
    day, tmdbId,
    game: {
      id: dailyGamePackageId(day, tmdbId), durationMs: DAILY_GAME.durationMs, answerLockMs: DAILY_GAME.answerLockMs,
      questions: [{ ...director, correctOption }, actor, decade, language, runtime],
    },
    copy: { film: title, questions: { director: copy, actor: copy, decade: copy, language: copy, runtime: copy } },
  };
}

function seed(day: string): string {
  return `insert into public.movies (id, tmdb_id, title, original_title, overview, poster_path)
          values (${quote(movieId)}, ${tmdbId}, ${quote(title)}, ${quote(title)}, 'Test film', '/test-film.jpg');
          insert into public.daily_movies (scheduled_date, movie_id) values (${quote(day)}, ${quote(movieId)});`;
}

function publish(pkg: DailyGameQuestionPackage): string {
  return `public.publish_daily_game_package(${quote(pkg.day)}::date, ${quote(JSON.stringify(pkg))}::jsonb)`;
}

function assertEmpty(day: string): void {
  assert.equal(sql(`select count(*) from public.daily_movies where scheduled_date = ${quote(day)};`), '0',
    'requires a disposable DB and an empty fixture date');
}

assertEmpty(today);
const invalid: DailyGameQuestionPackage[] = [
  packet(today, ['A', 'A\t', 'B'], 0),
  packet(today, ['A', ' a\n', 'B'], 0),
  packet(today, ['A', '\t\n ', 'B'], 0),
];
const blank = packet(today, ['A', 'B', 'C'], 0);
blank.copy.questions.director.prompt = '\t \n';
invalid.push(blank);
for (const candidate of invalid) assert.throws(() => parseDailyGamePackage(candidate, today));
const original = packet(today, [' A ', '\tB', 'C\n'], 0);
assert.deepEqual(parseDailyGamePackage(original, today), original);
const scopes = sql(`select has_function_privilege('anon', 'public.publish_daily_game_package(date,jsonb)', 'execute'),
  has_function_privilege('authenticated', 'public.publish_daily_game_package(date,jsonb)', 'execute'),
  has_function_privilege('service_role', 'public.publish_daily_game_package(date,jsonb)', 'execute'),
  has_table_privilege('service_role','public.daily_game_packages','INSERT,UPDATE,DELETE');`);
assert.equal(scopes, 'f|f|t|f');
const [stillEmpty, published, snapshot] = sql(`begin;
  ${seed(today)}
  set local role service_role;
  ${invalid.map((candidate) => `do $test$ begin
    perform ${publish(candidate)};
    raise exception 'Expected invalid package rejection';
    exception when sqlstate '22023' then null;
  end; $test$;`).join('\n')}
  select not exists(select 1 from public.daily_game_packages where scheduled_date = ${quote(today)});
  select ${publish(original)};
  update public.movies set title = 'Corrected catalog title', tmdb_id = ${tmdbId + 1} where id = ${quote(movieId)};
  set local role authenticated;
  select public.get_today_daily_game(${quote(today)}::date);
  rollback;`).split('\n');
assert.equal(stillEmpty, 't');
assert.equal(published, 't');
assert.deepEqual(JSON.parse(snapshot), original);
console.log('Publication ACL, matching whitespace validation, invalid-first recovery and film snapshot passed.');

const raceDay = sql(`select max_day + 1 from (select greatest(current_date, coalesce(max(scheduled_date), current_date)) as max_day from public.daily_movies) days;`);
assertEmpty(raceDay);
const first = packet(raceDay, ['A', 'B', 'C'], 0);
const second = packet(raceDay, ['C', 'A', 'B'], 1);
for (const candidate of [first, second]) parseDailyGamePackage(candidate, raceDay);
assert.notDeepEqual(first, second);

function session(name: string) {
  const child = spawn('docker', ['--context', 'desktop-linux', 'exec', '-i', '-e', `PGAPPNAME=${name}`, container, ...psqlArgs]);
  let output = '', error = '';
  child.stdout.on('data', (chunk: Buffer) => { output += chunk.toString(); });
  child.stderr.on('data', (chunk: Buffer) => { error += chunk.toString(); });
  child.stdin.on('error', () => undefined);
  const done = new Promise<{ code: number | null; output: string; error: string }>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve({ code, output, error }));
  });
  return { child, done, output: () => output };
}

async function until(check: () => boolean, message: string): Promise<void> {
  const limit = Date.now() + 8_000;
  while (!check()) {
    assert.ok(Date.now() < limit, message);
    await delay(50);
  }
}

const request = (candidate: DailyGameQuestionPackage) => `begin; set local statement_timeout = '12s'; set local role service_role;
  select case when ${publish(candidate)} then 'published' else 'already_published' end;\n`;
const nameA = 'daily_quiz_A_' + randomUUID(), nameB = 'daily_quiz_B_' + randomUUID();
sql(seed(raceDay));
const a = session(nameA), b = session(nameB);
try {
  a.child.stdin.write(request(first));
  await until(() => a.output().includes('published'), 'first session did not acquire the unique-key lock');
  b.child.stdin.end(request(second) + 'commit;\n');
  await until(() => sql(`select exists(select 1 from pg_stat_activity b where b.application_name = ${quote(nameB)}
    and (select pid from pg_stat_activity where application_name = ${quote(nameA)}) = any(pg_blocking_pids(b.pid)));`) === 't',
  'second first publication did not block behind the first transaction');
  a.child.stdin.end('commit;\n');
  const [winner, loser] = await Promise.all([a.done, b.done]);
  assert.equal(winner.code, 0, winner.error);
  assert.equal(loser.code, 0, loser.error);
  assert.equal(winner.output.trim(), 'published');
  assert.equal(loser.output.trim(), 'already_published');
  const saved = JSON.parse(sql(`select jsonb_agg(package) from public.daily_game_packages where scheduled_date = ${quote(raceDay)};`));
  assert.deepEqual(saved, [first]);
  console.log('Observed two distinct first publications block on PostgreSQL. One complete winning package persisted unchanged.');
} finally {
  for (const { child } of [a, b]) {
    if (!child.stdin.writableEnded) child.stdin.end('rollback;\n');
  }
  await Promise.allSettled([a.done, b.done]);
  sql(`delete from public.daily_game_packages where scheduled_date = ${quote(raceDay)} and movie_id = ${quote(movieId)};
       delete from public.daily_movies where scheduled_date = ${quote(raceDay)} and movie_id = ${quote(movieId)};
       delete from public.movies where id = ${quote(movieId)};`);
}

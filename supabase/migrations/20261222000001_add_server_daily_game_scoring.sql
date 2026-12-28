-- Expose only the game RPCs through the Data API. Keep tables and helpers out
-- of the exposed schemas, including the answer and scoring operations.
create schema game_private;
revoke all on schema game_private from public, anon, authenticated, service_role;

create table game_private.game_rule_versions (
  game_key text not null,
  version integer not null check (version > 0),
  question_count integer not null check (question_count > 0),
  duration_seconds integer not null check (duration_seconds > 0),
  points_per_correct integer not null check (points_per_correct >= 0),
  daily_points_cap integer not null check (daily_points_cap >= 0),
  legacy_cutoff_day date,
  legacy_cutoff_xid xid8,
  first_scored_day date,
  starts_paused boolean not null default false,
  primary key (game_key, version),
  check ((legacy_cutoff_day is null) = (legacy_cutoff_xid is null)),
  check (first_scored_day is null or (legacy_cutoff_day is not null and first_scored_day >= legacy_cutoff_day))
);

insert into game_private.game_rule_versions
  (game_key, version, question_count, duration_seconds, points_per_correct, daily_points_cap)
values ('daily_game', 1, 5, 60, 20, 100);

create table game_private.game_attempts (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_key text not null,
  play_day date not null,
  rules_version integer not null,
  package_date date references public.daily_game_packages(scheduled_date),
  started_at timestamptz not null,
  deadline_at timestamptz not null,
  finished_at timestamptz,
  settled_at timestamptz,
  finish_reason text,
  correct_count integer,
  incorrect_count integer,
  unanswered_count integer,
  foreign key (game_key, rules_version) references game_private.game_rule_versions(game_key, version),
  unique (id, user_id, game_key, play_day),
  check (game_key <> 'daily_game' or (package_date is not null and package_date = play_day)),
  check (deadline_at > started_at),
  check (
    (finished_at is null and settled_at is null and finish_reason is null
      and correct_count is null and incorrect_count is null and unanswered_count is null)
    or
    (finished_at is not null and settled_at is not null and finish_reason is not null
      and correct_count is not null and incorrect_count is not null and unanswered_count is not null
      and finished_at between started_at and deadline_at and settled_at >= finished_at
      and finish_reason in ('answered_all', 'expired')
      and correct_count >= 0 and incorrect_count >= 0 and unanswered_count >= 0)
  )
);

create unique index game_attempts_daily_once on game_private.game_attempts(user_id, play_day)
  where game_key = 'daily_game';
create unique index game_attempts_daily_active on game_private.game_attempts(user_id)
  where game_key = 'daily_game' and finished_at is null;
create index game_attempts_daily_due on game_private.game_attempts(deadline_at, id)
  where game_key = 'daily_game' and finished_at is null;

create table game_private.game_attempt_answers (
  attempt_id uuid not null references game_private.game_attempts(id) on delete cascade,
  question_position integer not null check (question_position > 0),
  question_id text not null,
  option_index integer not null check (option_index between 0 and 2),
  request_id uuid not null,
  accepted_at timestamptz not null,
  primary key (attempt_id, question_position),
  unique (attempt_id, question_id),
  unique (attempt_id, request_id)
);

create table game_private.game_score_ledger (
  attempt_id uuid primary key,
  user_id uuid not null,
  game_key text not null,
  play_day date not null,
  points integer not null check (points >= 0),
  awarded_at timestamptz not null,
  foreign key (attempt_id, user_id, game_key, play_day)
    references game_private.game_attempts(id, user_id, game_key, play_day) on delete cascade
);
create index game_score_ledger_history on game_private.game_score_ledger(user_id, awarded_at desc, attempt_id desc);

alter table game_private.game_rule_versions enable row level security;
alter table game_private.game_attempts enable row level security;
alter table game_private.game_attempt_answers enable row level security;
alter table game_private.game_score_ledger enable row level security;
revoke all on all tables in schema game_private from public, anon, authenticated, service_role;

create function game_private.clock_now()
returns timestamptz language sql volatile set search_path = ''
as $$ select pg_catalog.clock_timestamp() $$;

create function game_private.request_time()
returns timestamptz language sql stable set search_path = ''
as $$ select pg_catalog.statement_timestamp() $$;

create function game_private.istanbul_day(p_now timestamptz)
returns date language sql immutable set search_path = ''
as $$ select (p_now at time zone 'Europe/Istanbul')::date $$;

-- Operator only. Persist the legacy cutoff in its own transaction before
-- scheduling a scored day. This keeps delayed activation commits from
-- scoring a day whose key could have been served by the legacy endpoint.
create function game_private.schedule_daily_game_legacy_cutoff(p_cutoff_day date)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from game_private.game_rule_versions
    where game_key = 'daily_game' and version = 1 for update;
  if p_cutoff_day is null or not pg_catalog.isfinite(p_cutoff_day)
    or p_cutoff_day <= game_private.istanbul_day(game_private.clock_now()) then
    raise exception 'Legacy cutoff must use a future Istanbul date' using errcode = '22023';
  end if;
  update game_private.game_rule_versions
  set legacy_cutoff_day = p_cutoff_day, legacy_cutoff_xid = pg_catalog.pg_current_xact_id()
  where game_key = 'daily_game' and version = 1 and legacy_cutoff_day is null;
  if not found then
    raise exception 'Legacy cutoff is already scheduled' using errcode = '22023';
  end if;
end;
$$;

create function game_private.set_daily_game_starts_paused(p_paused boolean)
returns void language sql set search_path = '' as $$
  update game_private.game_rule_versions set starts_paused = p_paused
    where game_key = 'daily_game' and version = 1;
$$;

create function game_private.schedule_daily_game_scoring(p_first_day date)
returns void language plpgsql set search_path = '' as $$
declare
  rule game_private.game_rule_versions%rowtype;
begin
  select r.* into strict rule from game_private.game_rule_versions r
    where r.game_key = 'daily_game' and r.version = 1 for update;
  if rule.legacy_cutoff_day is null or rule.legacy_cutoff_xid = pg_catalog.pg_current_xact_id() then
    raise exception 'Commit the legacy cutoff before scheduling scoring' using errcode = '22023';
  end if;
  if p_first_day is null or not pg_catalog.isfinite(p_first_day)
    or p_first_day < rule.legacy_cutoff_day
    or p_first_day <= game_private.istanbul_day(game_private.clock_now()) then
    raise exception 'Scoring must start on a future Istanbul date' using errcode = '22023';
  end if;
  if not exists (select 1 from public.daily_game_packages where scheduled_date = p_first_day) then
    raise exception 'No game package for the first scored day' using errcode = '22023';
  end if;
  update game_private.game_rule_versions set first_scored_day = p_first_day
    where game_key = 'daily_game' and version = 1 and first_scored_day is null;
  if not found then
    raise exception 'Daily game scoring is already scheduled' using errcode = '22023';
  end if;
end;
$$;

-- Preserve the legacy shape and ACL before the cutoff. SQL NULL takes old
-- clients to their existing unavailable state, without returning a partial package.
create or replace function public.get_today_daily_game(p_expected_day date)
returns jsonb language sql stable security definer set search_path = '' as $$
  with today as materialized (
    select game_private.istanbul_day(game_private.request_time()) as day
  )
  select g.package
  from public.daily_game_packages g
  join today on today.day = g.scheduled_date
  where g.scheduled_date = p_expected_day and not exists (
    select 1 from game_private.game_rule_versions r
    where r.game_key = 'daily_game' and r.version = 1 and r.legacy_cutoff_day <= today.day
  );
$$;

create function game_private.caller_id(p_expected_user_id uuid default null)
returns uuid language plpgsql stable set search_path = '' as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_expected_user_id is not null and caller <> p_expected_user_id then
    raise exception 'Authentication identity mismatch' using errcode = '28000';
  end if;
  return caller;
end;
$$;

create function game_private.lobby(p_now timestamptz)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'status', case when p.package is null then 'unavailable' else 'ready' end,
    'availability', case
      when r.legacy_cutoff_day is null or r.legacy_cutoff_day > t.day then 'legacy'
      when r.first_scored_day is null or r.first_scored_day > t.day then 'activation_pending'
      when r.starts_paused then 'paused'
      when p.package is null then 'package_missing'
      else 'ready'
    end,
    'serverNow', p_now, 'today', t.day,
    'film', p.package #>> '{copy,film}',
    'questionCount', r.question_count, 'durationSeconds', r.duration_seconds
  )
  from (select game_private.istanbul_day(p_now) as day) t
  left join game_private.game_rule_versions r on r.game_key = 'daily_game' and r.version = 1
  left join public.daily_game_packages p on r.first_scored_day <= t.day and not r.starts_paused
    and p.scheduled_date = t.day;
$$;

-- Call only with a row already restricted to its owner and a server timestamp.
-- Explicit projections keep the private JSON from becoming an active DTO.
create function game_private.snapshot(p_attempt game_private.game_attempts, p_now timestamptz)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  payload jsonb;
  question_total integer;
  answered integer;
  next_position integer;
  question_key text;
  result jsonb;
begin
  select p.package, r.question_count into strict payload, question_total
  from public.daily_game_packages p
  join game_private.game_rule_versions r on r.game_key = p_attempt.game_key and r.version = p_attempt.rules_version
  where p.scheduled_date = p_attempt.package_date;
  select count(*)::integer into answered
  from game_private.game_attempt_answers a where a.attempt_id = p_attempt.id;

  result := jsonb_build_object(
    'attemptId', p_attempt.id, 'playDay', p_attempt.play_day,
    'serverNow', p_now, 'today', game_private.istanbul_day(p_now),
    'film', payload #>> '{copy,film}', 'questionCount', question_total,
    'startedAt', p_attempt.started_at, 'deadlineAt', p_attempt.deadline_at,
    'answeredCount', answered,
    'revision', answered + (p_attempt.finished_at is not null)::integer
  );
  if p_attempt.finished_at is not null then
    return result || jsonb_build_object(
      'status', 'completed', 'finishedAt', p_attempt.finished_at, 'finishReason', p_attempt.finish_reason,
      'correct', p_attempt.correct_count, 'incorrect', p_attempt.incorrect_count, 'unanswered', p_attempt.unanswered_count,
      'points', (select l.points from game_private.game_score_ledger l where l.attempt_id = p_attempt.id),
      'review', (
        select jsonb_agg(jsonb_build_object(
          'position', q.ordinality, 'questionId', q.value ->> 'id',
          'prompt', copy.value ->> 'prompt', 'options', copy.value -> 'options',
          'selectedOption', a.option_index, 'correctOption', q.value -> 'correctOption',
          'explanation', copy.value ->> 'explanation'
        ) order by q.ordinality)
        from jsonb_array_elements(payload #> '{game,questions}') with ordinality q
        cross join lateral (select payload #> array['copy', 'questions', q.value ->> 'id'] as value) copy
        left join game_private.game_attempt_answers a on a.attempt_id = p_attempt.id
          and a.question_position = q.ordinality
      )
    );
  end if;

  if p_now >= p_attempt.deadline_at then
    return result || jsonb_build_object('status', 'expired_pending');
  end if;

  next_position := answered + 1;
  question_key := payload #>> array['game', 'questions', answered::text, 'id'];
  return result || jsonb_build_object('status', 'active', 'question', jsonb_build_object(
    'position', next_position, 'questionId', question_key,
    'prompt', payload #>> array['copy', 'questions', question_key, 'prompt'],
    'options', payload #> array['copy', 'questions', question_key, 'options']
  ));
end;
$$;

-- The caller holds the attempt row lock and samples p_now after acquiring it.
-- The outcome and ledger must commit together, including zero-point finishes.
create function game_private.finish_if_due(p_attempt game_private.game_attempts, p_now timestamptz)
returns game_private.game_attempts language plpgsql set search_path = '' as $$
declare
  rule game_private.game_rule_versions%rowtype;
  answered integer;
  correct integer;
  completed game_private.game_attempts%rowtype;
begin
  if p_attempt.finished_at is not null then return p_attempt; end if;
  select * into strict rule from game_private.game_rule_versions r
    where r.game_key = p_attempt.game_key and r.version = p_attempt.rules_version;
  select count(*)::integer,
    count(*) filter (where a.option_index = (q.value ->> 'correctOption')::integer)::integer
  into answered, correct
  from public.daily_game_packages p
  cross join lateral jsonb_array_elements(p.package #> '{game,questions}') with ordinality q
  join game_private.game_attempt_answers a on a.attempt_id = p_attempt.id and a.question_position = q.ordinality
  where p.scheduled_date = p_attempt.package_date;

  if answered < rule.question_count and p_now < p_attempt.deadline_at then return p_attempt; end if;

  update game_private.game_attempts
  set finished_at = case when answered = rule.question_count then p_now else p_attempt.deadline_at end,
      settled_at = p_now,
      finish_reason = case when answered = rule.question_count then 'answered_all' else 'expired' end,
      correct_count = correct, incorrect_count = answered - correct,
      unanswered_count = rule.question_count - answered
  where id = p_attempt.id returning * into strict completed;

  insert into game_private.game_score_ledger (attempt_id, user_id, game_key, play_day, points, awarded_at)
  values (completed.id, completed.user_id, completed.game_key, completed.play_day,
    least(rule.daily_points_cap, correct * rule.points_per_correct), p_now);
  return completed;
end;
$$;

create function game_private.read_daily_game(p_attempt_id uuid, p_expected_user_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := game_private.caller_id(p_expected_user_id);
  server_now timestamptz := game_private.request_time();
  attempt game_private.game_attempts%rowtype;
begin
  select a.* into attempt from game_private.game_attempts a
  where a.user_id = caller and a.game_key = 'daily_game'
    and (a.id = p_attempt_id or (p_attempt_id is null and
      (a.finished_at is null or a.play_day = game_private.istanbul_day(server_now))))
  order by (a.finished_at is null) desc, a.play_day desc limit 1;
  if found then return game_private.snapshot(attempt, server_now); end if;
  if p_attempt_id is not null then return jsonb_build_object('status', 'not_found', 'serverNow', server_now); end if;
  return game_private.lobby(server_now);
end;
$$;

create function game_private.start_daily_game(p_expected_day date, p_expected_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := game_private.caller_id();
  server_now timestamptz;
  today date;
  attempt game_private.game_attempts%rowtype;
  rule game_private.game_rule_versions%rowtype;
begin
  if caller is distinct from p_expected_user_id then
    raise exception 'Authentication identity mismatch' using errcode = '28000';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('daily_game/' || caller::text, 0));

  -- A retried start may refer to yesterday if its original response was lost.
  select a.* into attempt from game_private.game_attempts a
  where a.user_id = caller and a.game_key = 'daily_game' and a.play_day = p_expected_day for update;
  server_now := game_private.clock_now();
  if found then
    attempt := game_private.finish_if_due(attempt, server_now);
    return game_private.snapshot(attempt, server_now);
  end if;

  select a.* into attempt from game_private.game_attempts a
  where a.user_id = caller and a.game_key = 'daily_game' and a.finished_at is null for update;
  server_now := game_private.clock_now();
  today := game_private.istanbul_day(server_now);
  if p_expected_day is distinct from today then
    return jsonb_build_object('status', 'day_changed', 'today', today, 'serverNow', server_now);
  end if;
  if found then
    attempt := game_private.finish_if_due(attempt, server_now);
    if attempt.finished_at is null then return game_private.snapshot(attempt, server_now); end if;
  end if;

  select r.* into rule from game_private.game_rule_versions r
  join public.daily_game_packages p on p.scheduled_date = today
  where r.game_key = 'daily_game' and r.version = 1 and r.first_scored_day <= today and not r.starts_paused
  for share of r;
  if not found then return game_private.lobby(server_now); end if;
  server_now := game_private.clock_now();
  if today is distinct from game_private.istanbul_day(server_now) then
    return jsonb_build_object('status', 'day_changed', 'today', game_private.istanbul_day(server_now), 'serverNow', server_now);
  end if;

  insert into game_private.game_attempts
    (user_id, game_key, play_day, rules_version, package_date, started_at, deadline_at)
  values (caller, rule.game_key, today, rule.version, today, server_now,
    server_now + pg_catalog.make_interval(secs => rule.duration_seconds))
  returning * into attempt;
  return game_private.snapshot(attempt, server_now);
end;
$$;

create function game_private.submit_daily_game_answer(
  p_attempt_id uuid, p_question_id text, p_option_index integer, p_request_id uuid
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := game_private.caller_id();
  attempt game_private.game_attempts%rowtype;
  prior game_private.game_attempt_answers%rowtype;
  server_now timestamptz;
  next_position integer;
  expected_question text;
begin
  select a.* into attempt from game_private.game_attempts a
  where a.id = p_attempt_id and a.user_id = caller and a.game_key = 'daily_game' for update;
  server_now := game_private.clock_now();
  if not found then return jsonb_build_object('status', 'not_found', 'serverNow', server_now); end if;

  -- A replay of a committed selection is acknowledged even after expiration.
  select a.* into prior from game_private.game_attempt_answers a
  where a.attempt_id = attempt.id and a.request_id = p_request_id;
  if found then
    attempt := game_private.finish_if_due(attempt, server_now);
    return game_private.snapshot(attempt, server_now)
      || jsonb_build_object('answerStatus', case
        when prior.question_id = p_question_id and prior.option_index = p_option_index then 'accepted'
        else 'request_conflict' end);
  end if;

  attempt := game_private.finish_if_due(attempt, server_now);
  if attempt.finished_at is not null then
    return game_private.snapshot(attempt, server_now) || jsonb_build_object('answerStatus', 'closed');
  end if;
  if p_request_id is null or p_question_id is null or p_option_index is null
    or p_option_index not between 0 and 2 or server_now < attempt.started_at then
    return game_private.snapshot(attempt, server_now) || jsonb_build_object('answerStatus', 'invalid_answer');
  end if;

  select count(*)::integer + 1 into next_position
  from game_private.game_attempt_answers a where a.attempt_id = attempt.id;
  select p.package #>> array['game', 'questions', (next_position - 1)::text, 'id'] into strict expected_question
  from public.daily_game_packages p where p.scheduled_date = attempt.package_date;
  if p_question_id is distinct from expected_question then
    return game_private.snapshot(attempt, server_now) || jsonb_build_object('answerStatus', 'stale_question');
  end if;

  insert into game_private.game_attempt_answers
    (attempt_id, question_position, question_id, option_index, request_id, accepted_at)
  values (attempt.id, next_position, expected_question, p_option_index, p_request_id, server_now);
  attempt := game_private.finish_if_due(attempt, server_now);
  return game_private.snapshot(attempt, server_now) || jsonb_build_object('answerStatus', 'accepted');
end;
$$;

create function game_private.sync_daily_game_attempt(p_attempt_id uuid, p_expected_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := game_private.caller_id(p_expected_user_id);
  attempt game_private.game_attempts%rowtype;
  server_now timestamptz;
begin
  select a.* into attempt from game_private.game_attempts a
  where a.user_id = caller and a.game_key = 'daily_game'
    and (a.id = p_attempt_id or (p_attempt_id is null and
      (a.finished_at is null or a.play_day = game_private.istanbul_day(game_private.clock_now()))))
  order by (a.finished_at is null) desc, a.play_day desc limit 1 for update;
  server_now := game_private.clock_now();
  if found then
    attempt := game_private.finish_if_due(attempt, server_now);
    return game_private.snapshot(attempt, server_now);
  end if;
  if p_attempt_id is not null then return jsonb_build_object('status', 'not_found', 'serverNow', server_now); end if;
  return game_private.read_daily_game(null, p_expected_user_id);
end;
$$;

-- Install a scheduled invocation at release time. Skip attempts currently
-- being processed by a player or another worker.
create function game_private.settle_expired_daily_games(p_limit integer default 100)
returns integer language plpgsql set search_path = '' as $$
declare
  attempt game_private.game_attempts%rowtype;
  cutoff timestamptz := game_private.clock_now();
  processed integer := 0;
begin
  if p_limit is null or p_limit not between 1 and 500 then
    raise exception 'Invalid expiry batch size' using errcode = '22023';
  end if;
  for attempt in
    select a.* from game_private.game_attempts a
    where a.game_key = 'daily_game' and a.finished_at is null and a.deadline_at <= cutoff
    order by a.deadline_at, a.id limit p_limit for update skip locked
  loop
    attempt := game_private.finish_if_due(attempt, game_private.clock_now());
    if attempt.finished_at is not null then processed := processed + 1; end if;
  end loop;
  return processed;
end;
$$;

create function game_private.level_for_points(p_total bigint)
returns jsonb language sql immutable set search_path = '' as $$
  with levels(number, threshold, title) as (
    values (1, 0, 'Çaylak'), (2, 200, 'Çöp Meraklısı'), (3, 500, 'Çöp Avcısı'),
      (4, 1000, 'Çöp Uzmanı'), (5, 1800, 'Çöp Gurmesi'),
      (6, 3000, 'Çöp Koleksiyoncusu'), (7, 5000, 'Çöp Kralı')
  ), current_level as (
    select * from levels where threshold <= p_total order by threshold desc limit 1
  )
  select jsonb_build_object(
    'totalPoints', p_total, 'level', l.number, 'title', l.title, 'levelThreshold', l.threshold,
    'nextLevelThreshold', n.threshold, 'pointsToNextLevel', coalesce(n.threshold - p_total, 0)
  )
  from current_level l left join levels n on n.number = l.number + 1;
$$;

create function game_private.read_game_progress(
  p_before_at timestamptz, p_before_attempt_id uuid, p_limit integer, p_expected_user_id uuid
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := game_private.caller_id(p_expected_user_id);
  total bigint;
  history jsonb;
begin
  if p_limit is null or p_limit not between 1 and 50
    or (p_before_at is null) <> (p_before_attempt_id is null) then
    raise exception 'Invalid game history pagination' using errcode = '22023';
  end if;
  select coalesce(sum(l.points), 0) into total from game_private.game_score_ledger l where l.user_id = caller;
  select coalesce(jsonb_agg(jsonb_build_object(
    'attemptId', l.attempt_id, 'gameKey', l.game_key, 'playDay', l.play_day, 'points', l.points, 'awardedAt', l.awarded_at
  ) order by l.awarded_at desc, l.attempt_id desc), '[]'::jsonb) into history
  from (
    select * from game_private.game_score_ledger l
    where l.user_id = caller
      and (p_before_at is null or (l.awarded_at, l.attempt_id) < (p_before_at, p_before_attempt_id))
    order by l.awarded_at desc, l.attempt_id desc limit p_limit
  ) l;
  return game_private.level_for_points(total) || jsonb_build_object('history', history);
end;
$$;

create function public.get_daily_game_state(p_attempt_id uuid default null, p_expected_user_id uuid default null)
returns jsonb language sql stable set search_path = '' as $$
  select game_private.read_daily_game(p_attempt_id, p_expected_user_id);
$$;
create function public.start_daily_game(p_expected_day date, p_expected_user_id uuid)
returns jsonb language sql set search_path = '' as $$
  select game_private.start_daily_game(p_expected_day, p_expected_user_id);
$$;
create function public.submit_daily_game_answer(
  p_attempt_id uuid, p_question_id text, p_option_index integer, p_request_id uuid
)
returns jsonb language sql set search_path = '' as $$
  select game_private.submit_daily_game_answer(p_attempt_id, p_question_id, p_option_index, p_request_id);
$$;
create function public.sync_daily_game_attempt(p_attempt_id uuid default null, p_expected_user_id uuid default null)
returns jsonb language sql set search_path = '' as $$
  select game_private.sync_daily_game_attempt(p_attempt_id, p_expected_user_id);
$$;
create function public.get_my_game_progress(
  p_before_at timestamptz default null, p_before_attempt_id uuid default null, p_limit integer default 20,
  p_expected_user_id uuid default null
)
returns jsonb language sql stable set search_path = '' as $$
  select game_private.read_game_progress(p_before_at, p_before_attempt_id, p_limit, p_expected_user_id);
$$;

revoke all on all functions in schema game_private from public, anon, authenticated, service_role;
grant usage on schema game_private to authenticated;
grant execute on function
  game_private.read_daily_game(uuid, uuid),
  game_private.start_daily_game(date, uuid),
  game_private.submit_daily_game_answer(uuid, text, integer, uuid),
  game_private.sync_daily_game_attempt(uuid, uuid),
  game_private.read_game_progress(timestamptz, uuid, integer, uuid)
to authenticated;

revoke all on function
  public.get_today_daily_game(date),
  public.get_daily_game_state(uuid, uuid),
  public.start_daily_game(date, uuid),
  public.submit_daily_game_answer(uuid, text, integer, uuid),
  public.sync_daily_game_attempt(uuid, uuid),
  public.get_my_game_progress(timestamptz, uuid, integer, uuid)
from public, anon, authenticated, service_role;
grant execute on function
  public.get_today_daily_game(date),
  public.get_daily_game_state(uuid, uuid),
  public.start_daily_game(date, uuid),
  public.submit_daily_game_answer(uuid, text, integer, uuid),
  public.sync_daily_game_attempt(uuid, uuid),
  public.get_my_game_progress(timestamptz, uuid, integer, uuid)
to authenticated;

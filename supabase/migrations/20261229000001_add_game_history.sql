create function game_private.read_game_history(
  p_expected_user_id uuid, p_before_at timestamptz, p_before_attempt_id uuid, p_limit integer
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := game_private.caller_id(p_expected_user_id);
  result jsonb;
begin
  if p_limit is null or p_limit not between 1 and 50
    or (p_before_at is null) <> (p_before_attempt_id is null) then
    raise exception 'Invalid game history pagination' using errcode = '22023';
  end if;

  with page as (
    select l.attempt_id, l.game_key, l.play_day, l.points, l.awarded_at, a.package_date,
      a.correct_count, a.incorrect_count, a.unanswered_count
    from game_private.game_score_ledger l
    join game_private.game_attempts a on a.id = l.attempt_id and a.user_id = caller
    where l.user_id = caller and a.finished_at is not null
      and (p_before_at is null or (l.awarded_at, l.attempt_id) < (p_before_at, p_before_attempt_id))
    order by l.awarded_at desc, l.attempt_id desc
    limit p_limit + 1
  ), numbered as (
    select page.*, row_number() over (order by awarded_at desc, attempt_id desc) as position
    from page
  )
  select jsonb_build_object(
    'hasMore', count(*) > p_limit,
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'attemptId', n.attempt_id, 'gameKey', n.game_key, 'playDay', n.play_day,
      'points', n.points, 'awardedAt', n.awarded_at, 'film', p.package #>> '{copy,film}',
      'correct', n.correct_count, 'incorrect', n.incorrect_count, 'unanswered', n.unanswered_count
    ) order by n.position) filter (where n.position <= p_limit), '[]'::jsonb)
  ) into result
  from numbered n
  left join public.daily_game_packages p on n.game_key = 'daily_game' and p.scheduled_date = n.package_date;
  return result;
end;
$$;

create function game_private.read_game_result(p_expected_user_id uuid, p_attempt_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := game_private.caller_id(p_expected_user_id);
  server_now timestamptz := game_private.request_time();
  attempt game_private.game_attempts%rowtype;
begin
  select a.* into attempt
  from game_private.game_attempts a
  join game_private.game_score_ledger l on l.attempt_id = a.id and l.user_id = caller
  where a.id = p_attempt_id and a.user_id = caller and a.finished_at is not null
    and a.game_key = 'daily_game';
  if not found then
    return jsonb_build_object('status', 'not_found', 'serverNow', server_now);
  end if;
  return game_private.snapshot(attempt, server_now);
end;
$$;

create function public.get_my_game_history(
  p_expected_user_id uuid, p_before_at timestamptz default null,
  p_before_attempt_id uuid default null, p_limit integer default 20
)
returns jsonb language sql stable set search_path = '' as $$
  select game_private.read_game_history(p_expected_user_id, p_before_at, p_before_attempt_id, p_limit);
$$;

create function public.get_my_game_result(p_expected_user_id uuid, p_attempt_id uuid)
returns jsonb language sql stable set search_path = '' as $$
  select game_private.read_game_result(p_expected_user_id, p_attempt_id);
$$;

revoke all on function
  game_private.read_game_history(uuid, timestamptz, uuid, integer),
  game_private.read_game_result(uuid, uuid),
  public.get_my_game_history(uuid, timestamptz, uuid, integer),
  public.get_my_game_result(uuid, uuid)
from public, anon, authenticated, service_role;
grant execute on function
  game_private.read_game_history(uuid, timestamptz, uuid, integer),
  game_private.read_game_result(uuid, uuid),
  public.get_my_game_history(uuid, timestamptz, uuid, integer),
  public.get_my_game_result(uuid, uuid)
to authenticated;

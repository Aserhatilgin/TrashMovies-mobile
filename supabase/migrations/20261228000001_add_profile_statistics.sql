create index game_attempts_finished_by_user on game_private.game_attempts (user_id)
  where finished_at is not null;

create function game_private.read_profile_stats(p_expected_user_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  caller uuid := game_private.caller_id(p_expected_user_id);
begin
  return (
    select jsonb_build_object(
      'gamesPlayed', count(*),
      'correctAnswers', coalesce(sum(a.correct_count), 0),
      'totalQuestions', coalesce(sum(a.correct_count + a.incorrect_count + a.unanswered_count), 0),
      'watchedMovies', (
        select count(*) from public.user_movie_interactions m
        where m.user_id = caller and m.watched_at is not null
      )
    )
    from game_private.game_attempts a
    where a.user_id = caller and a.finished_at is not null
  );
end;
$$;

create function public.get_my_profile_stats(p_expected_user_id uuid)
returns jsonb
language sql stable set search_path = ''
as $$
  select game_private.read_profile_stats(p_expected_user_id);
$$;

revoke all on function game_private.read_profile_stats(uuid), public.get_my_profile_stats(uuid)
  from public, anon, authenticated, service_role;
grant execute on function game_private.read_profile_stats(uuid), public.get_my_profile_stats(uuid)
  to authenticated;

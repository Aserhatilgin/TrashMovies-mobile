alter table public.daily_movies add constraint daily_movies_date_movie_key unique (scheduled_date, movie_id);

create table public.daily_game_packages (
  scheduled_date date primary key,
  movie_id uuid not null,
  package jsonb not null,
  published_at timestamptz not null default now(),
  constraint daily_game_packages_calendar_fkey foreign key (scheduled_date, movie_id)
    references public.daily_movies (scheduled_date, movie_id) on update restrict on delete restrict
);

alter table public.daily_game_packages enable row level security;
revoke all on table public.daily_game_packages from public, anon, authenticated, service_role;
grant select on table public.daily_game_packages to service_role;

create function public.publish_daily_game_package(p_day date, p_package jsonb)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  scheduled_movie uuid;
  scheduled_tmdb bigint;
  scheduled_title text;
  template_ids text[] := array['director', 'actor', 'decade', 'language', 'runtime'];
  -- Match JavaScript String.trim(), including Unicode whitespace and line terminators.
  trim_chars constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  definitions jsonb := p_package #> '{game,questions}';
  definition jsonb;
  question_copy jsonb;
  options jsonb;
  template text;
  idx integer;
begin
  select d.movie_id, m.tmdb_id, m.title into scheduled_movie, scheduled_tmdb, scheduled_title
  from public.daily_movies d join public.movies m on m.id = d.movie_id
  where d.scheduled_date = p_day
  for key share of d for share of m;

  if not found then
    raise exception 'No shared movie is scheduled for this date' using errcode = '22023';
  end if;
  if scheduled_tmdb > 9007199254740991
    or p_package -> 'tmdbId' is distinct from to_jsonb(scheduled_tmdb)
    or p_package #>> '{day}' is distinct from to_char(p_day, 'YYYY-MM-DD')
    or p_package #>> '{game,id}' is distinct from 'tmdb-v1-' || to_char(p_day, 'YYYY-MM-DD') || '-' || scheduled_tmdb
    or p_package #> '{game,durationMs}' is distinct from '60000'::jsonb
    or p_package #> '{game,answerLockMs}' is distinct from '350'::jsonb
    or jsonb_typeof(p_package #> '{copy,film}') is distinct from 'string'
    or nullif(btrim(p_package #>> '{copy,film}', trim_chars), '') is null
    or btrim(scheduled_title, trim_chars) = ''
    or jsonb_typeof(definitions) is distinct from 'array' then
    raise exception 'Daily game package does not match the shared movie or game format' using errcode = '22023';
  end if;
  if jsonb_array_length(definitions) <> cardinality(template_ids) then
    raise exception 'Daily game must contain all five questions' using errcode = '22023';
  end if;

  for idx in 1..cardinality(template_ids) loop
    template := template_ids[idx];
    definition := definitions -> (idx - 1);
    question_copy := p_package #> array['copy', 'questions', template];
    options := question_copy -> 'options';
    if definition ->> 'id' is distinct from template
      or not coalesce(definition -> 'correctOption' in ('0'::jsonb, '1'::jsonb, '2'::jsonb), false)
      or jsonb_typeof(question_copy -> 'prompt') is distinct from 'string'
      or nullif(btrim(question_copy ->> 'prompt', trim_chars), '') is null
      or jsonb_typeof(question_copy -> 'explanation') is distinct from 'string'
      or nullif(btrim(question_copy ->> 'explanation', trim_chars), '') is null
      or jsonb_typeof(options) is distinct from 'array' then
      raise exception 'Invalid daily game question: %', template using errcode = '22023';
    end if;
    if jsonb_array_length(options) <> 3 or (
      -- Use locale-independent ASCII case folding on both mobile and PostgreSQL.
      select count(distinct translate(btrim(choice #>> '{}', trim_chars),
        'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz') collate pg_catalog."C")
      from jsonb_array_elements(options) as choice
      where jsonb_typeof(choice) = 'string' and btrim(choice #>> '{}', trim_chars) <> ''
    ) <> 3 then
      raise exception 'Daily game question requires three distinct options: %', template using errcode = '22023';
    end if;
  end loop;

  insert into public.daily_game_packages (scheduled_date, movie_id, package)
  values (p_day, scheduled_movie, jsonb_set(p_package, '{copy,film}', to_jsonb(scheduled_title)))
  on conflict (scheduled_date) do nothing;
  return found;
end;
$$;

create function public.get_today_daily_game(p_expected_day date)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select g.package
  from public.daily_game_packages g
  where g.scheduled_date = p_expected_day
    and g.scheduled_date = (statement_timestamp() at time zone 'Europe/Istanbul')::date;
$$;

revoke all on function public.publish_daily_game_package(date, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.publish_daily_game_package(date, jsonb) to service_role;
revoke all on function public.get_today_daily_game(date) from public, anon, authenticated, service_role;
grant execute on function public.get_today_daily_game(date) to authenticated;

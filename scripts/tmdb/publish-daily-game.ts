import { createClient } from '@supabase/supabase-js';
import { validateSupabaseProject, validateSupabaseServiceRoleKey } from './config.ts';
import { generateDailyGameQuestions } from './daily-game-questions.ts';
import { isValidDate } from './normalize-movie.ts';
import { TmdbClient } from './tmdb-client.ts';

function publicationClient(target: '--local' | '--remote') {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) throw new Error('Supabase publication configuration is incomplete.');
  const parsed = new URL(url);
  if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error('Expected a Supabase API origin.');
  }
  if (target === '--local') {
    if (parsed.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(parsed.hostname) || !parsed.port) {
      throw new Error('Local publication requires a loopback HTTP origin with a port.');
    }
  } else {
    validateSupabaseProject(url, process.env.SUPABASE_EXPECTED_PROJECT_REF?.trim() ?? '');
  }
  validateSupabaseServiceRoleKey(key);
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function main(): Promise<void> {
  const [day, target, ...extra] = process.argv.slice(2);
  if (!day || !isValidDate(day) || (target !== '--local' && target !== '--remote') || extra.length) {
    throw new Error('Usage: node scripts/tmdb/publish-daily-game.ts YYYY-MM-DD --local|--remote');
  }
  const supabase = publicationClient(target);
  const published = await supabase.from('daily_game_packages').select('scheduled_date').eq('scheduled_date', day).maybeSingle();
  if (published.error) throw new Error('Unable to check published daily games.');
  if (published.data) {
    console.log(JSON.stringify({ status: 'already_published', day }));
    return;
  }

  const schedule = await supabase.from('daily_movies').select('movies!daily_movies_movie_id_fkey(tmdb_id)')
    .eq('scheduled_date', day).maybeSingle().overrideTypes<{ movies: { tmdb_id: number } } | null, { merge: false }>();
  if (schedule.error) throw new Error('Unable to read the shared movie calendar.');
  if (!schedule.data) throw new Error('No shared movie is scheduled for this date.');
  const tmdbId = schedule.data.movies.tmdb_id;
  const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim();
  if (!token) throw new Error('TMDB_READ_ACCESS_TOKEN is required.');
  const tmdb = new TmdbClient(token);
  const [details, credits] = await Promise.all([tmdb.fetchMovieDetails(tmdbId), tmdb.fetchMovieCredits(tmdbId)]);
  const result = generateDailyGameQuestions({ day, tmdbId, details, credits });
  if (result.status === 'incomplete') {
    console.log(JSON.stringify(result));
    process.exitCode = 1;
    return;
  }

  const { data, error } = await supabase.rpc('publish_daily_game_package', { p_day: day, p_package: result.package });
  if (error || typeof data !== 'boolean') throw new Error('Unable to publish the daily game package.');
  console.log(JSON.stringify({ status: data ? 'published' : 'already_published', day, tmdbId }));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Daily game publication failed.');
  process.exitCode = 1;
});

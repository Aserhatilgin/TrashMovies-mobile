import { readFile, writeFile } from 'node:fs/promises';
import { previewDailyGameBatch, publishDailyGameBatch, type ScheduledMovie } from './daily-game-batch.ts';
import { dailyGamePublicationClient } from './daily-game-publication-client.ts';
import { TmdbClient } from './tmdb-client.ts';

function calendarReader(supabase: ReturnType<typeof dailyGamePublicationClient>['supabase']) {
  return async (day: string): Promise<ScheduledMovie | null> => {
    const { data, error } = await supabase.from('daily_movies')
      .select('movie_id, movies!daily_movies_movie_id_fkey(tmdb_id, title)')
      .eq('scheduled_date', day).maybeSingle()
      .overrideTypes<{ movie_id: string; movies: { tmdb_id: number; title: string } } | null, { merge: false }>();
    if (error) throw new Error('Unable to read the shared movie calendar.');
    return data && { movieId: data.movie_id, tmdbId: data.movies.tmdb_id, title: data.movies.title };
  };
}

async function preview(start: string, end: string, path: string): Promise<void> {
  const { supabase, projectRef } = dailyGamePublicationClient('--remote');
  const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim();
  if (!token) throw new Error('TMDB_READ_ACCESS_TOKEN is required for preview.');
  const tmdb = new TmdbClient(token);
  const manifest = await previewDailyGameBatch(projectRef, { start, end }, calendarReader(supabase), async (tmdbId) => {
    // Each of the three preview workers runs at most one TMDB request at a time.
    const details = await tmdb.fetchMovieDetails(tmdbId);
    const credits = await tmdb.fetchMovieCredits(tmdbId);
    return { details, credits };
  });
  const ready = manifest.days.filter((entry) => entry.status === 'ready');
  await writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({
    mode: 'preview', range: manifest.range, ready: ready.length,
    questions: ready.reduce((sum, entry) => sum + entry.package.game.questions.length, 0),
    days: manifest.days.map((entry) => entry.status === 'ready'
      ? { day: entry.day, status: entry.status, movie: entry.movie } : entry),
  }, null, 2));
  if (ready.length !== manifest.days.length) process.exitCode = 1;
}

async function publish(path: string): Promise<void> {
  const { supabase, projectRef } = dailyGamePublicationClient('--remote');
  const contents = await readFile(path, 'utf8');
  let manifest: unknown;
  try {
    manifest = JSON.parse(contents);
  } catch {
    throw new Error('Daily game manifest is not valid JSON.');
  }
  const days = await publishDailyGameBatch(manifest, projectRef, {
    readCalendar: calendarReader(supabase),
    async isPublished(day) {
      const { data, error } = await supabase.from('daily_game_packages')
        .select('scheduled_date').eq('scheduled_date', day).maybeSingle();
      if (error) throw new Error('Unable to check published daily games.');
      return data !== null;
    },
    async publish(day, game) {
      const { data, error } = await supabase.rpc('publish_daily_game_package', { p_day: day, p_package: game });
      if (error || typeof data !== 'boolean') throw new Error('Unable to publish the daily game package.');
      return data;
    },
  });
  console.log(JSON.stringify({ mode: 'publish', days }, null, 2));
  if (days.some(({ status }) => status !== 'published' && status !== 'already_published')) process.exitCode = 1;
}

async function main([mode, ...args]: string[]): Promise<void> {
  if (mode === 'preview' && args.length === 3) return preview(args[0], args[1], args[2]);
  if (mode === 'publish' && args.length === 1) return publish(args[0]);
  throw new Error('Usage: daily-game-batch-cli.ts preview START END MANIFEST | publish MANIFEST');
}

main(process.argv.slice(2)).catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Daily game batch failed.');
  process.exitCode = 1;
});

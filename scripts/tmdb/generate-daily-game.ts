import { generateDailyGameQuestions } from './daily-game-questions.ts';
import { isValidDate } from './normalize-movie.ts';
import { TmdbClient } from './tmdb-client.ts';

async function main(): Promise<void> {
  const [day, rawTmdbId, ...extra] = process.argv.slice(2);
  const tmdbId = Number(rawTmdbId);
  if (!day || !isValidDate(day) || !rawTmdbId || !/^\d+$/.test(rawTmdbId)
    || !Number.isSafeInteger(tmdbId) || tmdbId < 1 || extra.length > 0) {
    throw new Error('Usage: node scripts/tmdb/generate-daily-game.ts YYYY-MM-DD TMDB_ID');
  }

  const token = process.env.TMDB_READ_ACCESS_TOKEN?.trim();
  if (!token) throw new Error('TMDB_READ_ACCESS_TOKEN is required.');
  const client = new TmdbClient(token);
  const [details, credits] = await Promise.all([client.fetchMovieDetails(tmdbId), client.fetchMovieCredits(tmdbId)]);
  const result = generateDailyGameQuestions({ day, tmdbId, details, credits });
  console.log(JSON.stringify(result, null, 2));
  if (result.status === 'incomplete') process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Daily game generation failed.');
  process.exitCode = 1;
});

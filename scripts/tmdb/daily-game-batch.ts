import { parseDailyGamePackage, type DailyGameQuestionPackage } from '../../src/features/daily-game/questionPackage.ts';
import { generateDailyGameQuestions, type DailyGameQuestionInput, type DailyGameQuestionResult } from './daily-game-questions.ts';
import { isValidDate } from './normalize-movie.ts';
import { isRecord, TmdbRequestError } from './tmdb-client.ts';

export const BATCH_TIME_ZONE = 'Europe/Istanbul';
const PREVIEW_WORKERS = 3;
const MOVIE_ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

interface DateRange {
  start: string;
  end: string;
}

export interface ScheduledMovie {
  movieId: string;
  tmdbId: number;
  title: string;
}

interface ReadyDay {
  day: string;
  status: 'ready';
  movie: ScheduledMovie;
  package: DailyGameQuestionPackage;
}

type PreviewDay = ReadyDay | {
  day: string;
  status: 'missing_calendar' | 'calendar_error' | 'missing_tmdb_data' | 'tmdb_unavailable'
    | 'tmdb_request_failed' | 'invalid_package';
  movie?: ScheduledMovie;
  issues?: Extract<DailyGameQuestionResult, { status: 'incomplete' }>['issues'];
  detail?: string;
};

interface PreviewManifest {
  version: 1;
  timeZone: typeof BATCH_TIME_ZONE;
  projectRef: string;
  range: DateRange;
  days: PreviewDay[];
}

type ReadCalendar = (day: string) => Promise<ScheduledMovie | null>;
type ReadTmdb = (tmdbId: number) => Promise<Pick<DailyGameQuestionInput, 'details' | 'credits'>>;

interface Publication {
  readCalendar: ReadCalendar;
  isPublished(day: string): Promise<boolean>;
  publish(day: string, game: DailyGameQuestionPackage): Promise<boolean>;
}

interface PublicationResult {
  day: string;
  status: 'published' | 'already_published' | 'calendar_changed' | 'read_failed' | 'publish_failed';
}

export function istanbulRangeDays(start: string, end: string): string[] {
  if (!isValidDate(start) || !isValidDate(end)
    || start.startsWith('0000') || end.startsWith('0000') || start > end) {
    throw new Error('Expected an inclusive Istanbul date range in YYYY-MM-DD order.');
  }
  // These are Istanbul civil dates, not instants. UTC arithmetic advances only the calendar label.
  const day = new Date(`${start}T00:00:00Z`);
  const last = Date.parse(`${end}T00:00:00Z`);
  const dates: string[] = [];
  while (day.getTime() <= last) {
    dates.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return dates;
}

function isScheduledMovie(movie: unknown): movie is ScheduledMovie {
  return isRecord(movie) && typeof movie.movieId === 'string' && MOVIE_ID.test(movie.movieId)
    && typeof movie.tmdbId === 'number' && Number.isSafeInteger(movie.tmdbId) && movie.tmdbId > 0
    && typeof movie.title === 'string' && movie.title.trim().length > 0;
}

function validatePackage(value: unknown, day: string, movie: ScheduledMovie): DailyGameQuestionPackage {
  const game = parseDailyGamePackage(value, day);
  if (game.tmdbId !== movie.tmdbId || game.copy.film !== movie.title) {
    throw new Error('Daily game package does not match the scheduled film.');
  }
  return game;
}

async function previewDay(day: string, readCalendar: ReadCalendar, readTmdb: ReadTmdb): Promise<PreviewDay> {
  let movie: ScheduledMovie | null;
  try {
    movie = await readCalendar(day);
  } catch {
    return { day, status: 'calendar_error' };
  }
  if (movie === null) return { day, status: 'missing_calendar' };
  if (!isScheduledMovie(movie)) return { day, status: 'calendar_error' };

  let data: Awaited<ReturnType<ReadTmdb>>;
  try {
    data = await readTmdb(movie.tmdbId);
  } catch (error) {
    if (error instanceof TmdbRequestError) {
      const status = error.reason === 'missing_data' ? 'missing_tmdb_data'
        : error.reason === 'unavailable' ? 'tmdb_unavailable' : 'tmdb_request_failed';
      return { day, movie, status, detail: error.message };
    }
    return { day, movie, status: 'tmdb_request_failed' };
  }

  try {
    const result = generateDailyGameQuestions({ day, tmdbId: movie.tmdbId, ...data });
    if (result.status === 'incomplete') {
      return { day, movie, status: 'missing_tmdb_data', issues: result.issues };
    }
    // The publication RPC stores the calendar title in the package.
    const value = { ...result.package, copy: { ...result.package.copy, film: movie.title } };
    return { day, movie, status: 'ready', package: validatePackage(value, day, movie) };
  } catch {
    return { day, movie, status: 'invalid_package' };
  }
}

export async function previewDailyGameBatch(
  projectRef: string, range: DateRange, readCalendar: ReadCalendar, readTmdb: ReadTmdb,
): Promise<PreviewManifest> {
  const dates = istanbulRangeDays(range.start, range.end);
  const days: PreviewDay[] = [];
  let next = 0;
  const worker = async () => {
    while (next < dates.length) {
      const index = next++;
      days[index] = await previewDay(dates[index], readCalendar, readTmdb);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PREVIEW_WORKERS, dates.length) }, worker));
  return { version: 1, timeZone: BATCH_TIME_ZONE, projectRef, range, days };
}

function readyDays(value: unknown, projectRef: string): ReadyDay[] {
  if (!isRecord(value) || value.version !== 1 || value.timeZone !== BATCH_TIME_ZONE
    || value.projectRef !== projectRef || !isRecord(value.range)
    || typeof value.range.start !== 'string' || typeof value.range.end !== 'string'
    || !Array.isArray(value.days)) {
    throw new Error('Invalid daily game manifest or target project.');
  }
  const dates = istanbulRangeDays(value.range.start, value.range.end);
  const entries: unknown[] = value.days;
  if (entries.length !== dates.length) throw new Error('Manifest does not cover the entire date range.');
  return dates.map((day, index) => {
    const entry = entries[index];
    if (!isRecord(entry) || entry.day !== day || entry.status !== 'ready' || !isScheduledMovie(entry.movie)) {
      throw new Error(`Manifest has no verified package for ${day}.`);
    }
    try {
      return { day, status: 'ready', movie: entry.movie, package: validatePackage(entry.package, day, entry.movie) };
    } catch {
      throw new Error(`Invalid manifest package for ${day}.`);
    }
  });
}

export async function publishDailyGameBatch(
  value: unknown, projectRef: string, publication: Publication,
): Promise<PublicationResult[]> {
  const days = readyDays(value, projectRef);
  const results: PublicationResult[] = [];
  for (const { day, movie, package: game } of days) {
    let current: ScheduledMovie | null;
    try {
      if (await publication.isPublished(day)) {
        results.push({ day, status: 'already_published' });
        continue;
      }
      current = await publication.readCalendar(day);
    } catch {
      results.push({ day, status: 'read_failed' });
      continue;
    }
    if (!current || current.movieId !== movie.movieId || current.tmdbId !== movie.tmdbId || current.title !== movie.title) {
      results.push({ day, status: 'calendar_changed' });
      continue;
    }
    try {
      const inserted = await publication.publish(day, game);
      results.push({ day, status: inserted ? 'published' : 'already_published' });
    } catch {
      results.push({ day, status: 'publish_failed' });
    }
  }
  return results;
}

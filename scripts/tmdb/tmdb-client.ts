import type {
  TmdbDiscoverPage,
  TmdbGenre,
  TmdbMovieCandidate,
  TmdbMovieCredits,
} from './types.ts';

const TMDB_API_BASE_URL = 'https://api.themoviedb.org/3';
const TMDB_LANGUAGE = 'en-US';
const MIN_TMDB_RATING = 1;
const MAX_TMDB_RATING = 5;
const MIN_VOTE_COUNT = 100;
const MIN_RUNTIME_MINUTES = 60;
const MAX_RETRIES = 3;
const MAX_TMDB_PAGE = 500;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRY_DELAY_MS = 15_000;

export class TmdbRequestError extends Error {
  readonly reason: 'missing_data' | 'unavailable' | 'request_failed';

  constructor(message: string, reason: TmdbRequestError['reason']) {
    super(message);
    this.reason = reason;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function releaseDateCutoff(): string {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - 90);
  return cutoff.toISOString().slice(0, 10);
}

export class TmdbClient {
  private readonly readAccessToken: string;

  constructor(readAccessToken: string) {
    this.readAccessToken = readAccessToken;
  }

  private async get(path: string, searchParams?: URLSearchParams): Promise<unknown> {
    const url = new URL(`${TMDB_API_BASE_URL}${path}`);

    if (searchParams) {
      url.search = searchParams.toString();
    }

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
      let response: Response;

      try {
        response = await fetch(url, {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${this.readAccessToken}`,
          },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (response.ok) return await response.json() as unknown;
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new TmdbRequestError('TMDB returned invalid JSON.', 'missing_data');
        }
        if (attempt === MAX_RETRIES) {
          throw new TmdbRequestError(
            `TMDB request failed after ${MAX_RETRIES} attempts or exceeded the ${REQUEST_TIMEOUT_MS}ms timeout.`,
            'unavailable',
          );
        }

        await wait(500 * 2 ** (attempt - 1));
        continue;
      }

      const shouldRetry = response.status === 408 || response.status === 429 || response.status >= 500;
      const failure = new TmdbRequestError(
        `TMDB request failed with HTTP ${response.status}.`,
        response.status === 404 ? 'missing_data' : shouldRetry ? 'unavailable' : 'request_failed',
      );

      if (!shouldRetry || attempt === MAX_RETRIES) {
        throw failure;
      }

      const retryAfterHeader = response.headers.get('retry-after');
      const retryAfterSeconds = Number(retryAfterHeader);
      const retryAfterDate = retryAfterHeader && !Number.isFinite(retryAfterSeconds)
        ? Date.parse(retryAfterHeader) - Date.now() : 0;
      const retryDelay =
        Number.isFinite(retryAfterSeconds) &&
        retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
          : Math.max(500 * 2 ** (attempt - 1), retryAfterDate || 0);

      if (retryDelay > MAX_RETRY_DELAY_MS) throw failure;
      await wait(retryDelay);
    }

    throw new Error('TMDB request failed after all retry attempts.');
  }

  async fetchMovieGenres(): Promise<TmdbGenre[]> {
    const payload = await this.get(
      '/genre/movie/list',
      new URLSearchParams({ language: TMDB_LANGUAGE }),
    );

    if (!isRecord(payload) || !Array.isArray(payload.genres)) {
      throw new Error('TMDB returned an invalid movie genre response.');
    }

    return payload.genres.map((genre) => {
      if (
        !isRecord(genre) ||
        !Number.isInteger(genre.id) ||
        typeof genre.name !== 'string' ||
        genre.name.trim() === ''
      ) {
        throw new Error('TMDB returned an invalid genre entry.');
      }

      return { id: genre.id as number, name: genre.name.trim() };
    });
  }

  async fetchMovieDetails(tmdbId: number): Promise<TmdbMovieCandidate> {
    if (!Number.isInteger(tmdbId) || tmdbId < 1) {
      throw new Error('TMDB movie details require a positive integer ID.');
    }

    const payload = await this.get(
      `/movie/${tmdbId}`,
      new URLSearchParams({ language: TMDB_LANGUAGE }),
    );

    if (
      !isRecord(payload) ||
      payload.id !== tmdbId ||
      !Array.isArray(payload.genres) ||
      payload.genres.some(
        (genre) =>
          !isRecord(genre) ||
          !Number.isInteger(genre.id) ||
          Number(genre.id) < 1 ||
          typeof genre.name !== 'string' ||
          genre.name.trim() === '',
      )
    ) {
      throw new TmdbRequestError(`TMDB returned invalid details for movie ${tmdbId}.`, 'missing_data');
    }

    return {
      ...payload,
      genre_ids: payload.genres.map((genre) => (genre as TmdbGenre).id),
    };
  }

  async fetchMovieCredits(tmdbId: number): Promise<TmdbMovieCredits> {
    if (!Number.isSafeInteger(tmdbId) || tmdbId < 1) {
      throw new Error('TMDB movie credits require a positive integer ID.');
    }

    const payload = await this.get(
      `/movie/${tmdbId}/credits`,
      new URLSearchParams({ language: TMDB_LANGUAGE }),
    );
    if (!isRecord(payload) || payload.id !== tmdbId) {
      throw new TmdbRequestError(`TMDB returned invalid credits for movie ${tmdbId}.`, 'missing_data');
    }

    return payload;
  }

  async searchMoviesByTitleAndYear(
    title: string,
    year: number,
    page = 1,
  ): Promise<TmdbDiscoverPage> {
    if (title.trim() === '' || !Number.isInteger(year) || year < 1) {
      throw new Error('TMDB movie search requires a title and release year.');
    }
    if (!Number.isInteger(page) || page < 1 || page > MAX_TMDB_PAGE) {
      throw new Error(`TMDB page must be between 1 and ${MAX_TMDB_PAGE}.`);
    }

    const payload = await this.get(
      '/search/movie',
      new URLSearchParams({
        include_adult: 'false',
        language: TMDB_LANGUAGE,
        page: String(page),
        query: title,
        year: String(year),
      }),
    );

    if (
      !isRecord(payload) ||
      !Number.isInteger(payload.page) ||
      !Number.isInteger(payload.total_pages) ||
      !Array.isArray(payload.results)
    ) {
      throw new Error('TMDB returned an invalid movie search response.');
    }

    return {
      page: payload.page as number,
      totalPages: Math.min(payload.total_pages as number, MAX_TMDB_PAGE),
      results: payload.results.map((result): TmdbMovieCandidate =>
        isRecord(result) ? result : {},
      ),
    };
  }

  async fetchMovieCandidates(page: number): Promise<TmdbDiscoverPage> {
    if (!Number.isInteger(page) || page < 1 || page > MAX_TMDB_PAGE) {
      throw new Error(`TMDB page must be between 1 and ${MAX_TMDB_PAGE}.`);
    }

    const payload = await this.get(
      '/discover/movie',
      new URLSearchParams({
        include_adult: 'false',
        include_video: 'false',
        language: TMDB_LANGUAGE,
        page: String(page),
        'primary_release_date.lte': releaseDateCutoff(),
        sort_by: 'vote_count.desc',
        'vote_average.gte': String(MIN_TMDB_RATING),
        'vote_average.lte': String(MAX_TMDB_RATING),
        'vote_count.gte': String(MIN_VOTE_COUNT),
        'with_runtime.gte': String(MIN_RUNTIME_MINUTES),
      }),
    );

    if (
      !isRecord(payload) ||
      !Number.isInteger(payload.page) ||
      !Number.isInteger(payload.total_pages) ||
      !Array.isArray(payload.results)
    ) {
      throw new Error('TMDB returned an invalid movie discovery response.');
    }

    return {
      page: payload.page as number,
      totalPages: Math.min(payload.total_pages as number, MAX_TMDB_PAGE),
      results: payload.results.map((result): TmdbMovieCandidate =>
        isRecord(result) ? result : {},
      ),
    };
  }
}

export const tmdbFilterSummary = {
  adultContent: 'excluded',
  maximumRating: MAX_TMDB_RATING,
  minimumRating: MIN_TMDB_RATING,
  minimumRuntimeMinutes: MIN_RUNTIME_MINUTES,
  minimumVoteCount: MIN_VOTE_COUNT,
  releaseDateCutoffDays: 90,
} as const;

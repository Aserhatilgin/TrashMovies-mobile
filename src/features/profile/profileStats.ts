import type { GameProgress } from '../daily-game/scoredGame';

export interface ProfileStats {
  gamesPlayed: number;
  correctAnswers: number;
  totalQuestions: number;
  watchedMovies: number;
}

export function parseProfileStats(data: unknown): ProfileStats {
  const stats = data as Partial<ProfileStats> | null;
  const { gamesPlayed, correctAnswers, totalQuestions, watchedMovies } = stats ?? {};
  if (typeof gamesPlayed !== 'number' || typeof correctAnswers !== 'number'
    || typeof totalQuestions !== 'number' || typeof watchedMovies !== 'number'
    || [gamesPlayed, correctAnswers, totalQuestions, watchedMovies].some(n => !Number.isSafeInteger(n) || n < 0)
    || correctAnswers > totalQuestions || totalQuestions < gamesPlayed
    || (gamesPlayed === 0 && totalQuestions !== 0)) {
    throw new Error('Invalid profile statistics');
  }
  return { gamesPlayed, correctAnswers, totalQuestions, watchedMovies };
}

export function successPercent(stats: ProfileStats): number | null {
  return stats.totalQuestions === 0 ? null : Math.round(100 * stats.correctAnswers / stats.totalQuestions);
}

export function levelPercent(progress: GameProgress): number {
  const { totalPoints, levelThreshold, nextLevelThreshold } = progress;
  if (nextLevelThreshold === null) return 100;
  return 100 * (totalPoints - levelThreshold) / (nextLevelThreshold - levelThreshold);
}

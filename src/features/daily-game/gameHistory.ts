import { parseScoredGame, type CompletedGame } from './scoredGame.ts';

export interface HistoryCursor {
  attemptId: string;
  awardedAt: string;
}

export interface GameHistoryItem extends HistoryCursor {
  gameKey: string;
  playDay: string;
  film: string | null;
  points: number;
  correct: number;
  incorrect: number;
  unanswered: number;
}

export interface GameHistoryPage {
  items: GameHistoryItem[];
  hasMore: boolean;
}

export const historyPageSize = 20;

export function isAttemptId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

function parseItem(value: unknown): GameHistoryItem {
  const row = value as Partial<GameHistoryItem> | null;
  const { attemptId, gameKey, awardedAt, playDay, film, points, correct, incorrect, unanswered } = row ?? {};
  if (!isAttemptId(attemptId) || typeof gameKey !== 'string' || !gameKey.trim()
    || typeof awardedAt !== 'string' || !Number.isFinite(Date.parse(awardedAt))
    || typeof playDay !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(playDay)
    || (film !== null && typeof film !== 'string')
    || typeof points !== 'number' || typeof correct !== 'number'
    || typeof incorrect !== 'number' || typeof unanswered !== 'number'
    || [points, correct, incorrect, unanswered].some(n => !Number.isSafeInteger(n) || n < 0)) {
    throw new Error('Invalid game history item');
  }
  if (gameKey === 'daily_game' && (!film?.trim() || correct + incorrect + unanswered !== 5 || points !== correct * 20)) {
    throw new Error('Invalid daily game summary');
  }
  return { attemptId, gameKey, awardedAt, playDay, film, points, correct, incorrect, unanswered };
}

export function parseGameHistory(value: unknown): GameHistoryPage {
  const page = value as Partial<GameHistoryPage> | null;
  if (!Array.isArray(page?.items) || typeof page.hasMore !== 'boolean'
    || page.items.length > historyPageSize || (page.hasMore && page.items.length !== historyPageSize)) {
    throw new Error('Invalid game history page');
  }
  const items = page.items.map(parseItem);
  if (new Set(items.map(item => item.attemptId)).size !== items.length) {
    throw new Error('Duplicate game history item');
  }
  return { items, hasMore: page.hasMore };
}

export function appendHistory(previous: GameHistoryItem[], next: GameHistoryItem[]): GameHistoryItem[] {
  const known = new Set(previous.map(item => item.attemptId));
  const added = next.filter(item => !known.has(item.attemptId));
  if (next.length && !added.length) throw new Error('Game history cursor did not advance');
  return [...previous, ...added];
}

export function parseGameResult(value: unknown, attemptId: string): CompletedGame | null {
  const result = parseScoredGame(value);
  if (result.status === 'not_found') return null;
  if (result.status !== 'completed' || result.attemptId.toLowerCase() !== attemptId.toLowerCase()) {
    throw new Error('Unexpected game result');
  }
  return result;
}

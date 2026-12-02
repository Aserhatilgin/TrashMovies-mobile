import { acceptAnswer, attemptStorageKey, DAILY_GAME, finishExpiredAttempt, parseAttempt, startAttempt, type DailyGameAttempt } from './model.ts';

export interface GameStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<unknown>;
}
export interface DailyGameRepository {
  now: () => number;
  load: (userId: string, day: string, quizId?: string) => Promise<DailyGameAttempt | null>;
  start: (userId: string, day: string, quizId?: string) => Promise<DailyGameAttempt>;
  answer: (userId: string, day: string, question: number, option: number, quizId?: string) => Promise<DailyGameAttempt | null>;
}

export function createDailyGameRepository(storage: GameStorage, now: () => number = Date.now): DailyGameRepository {
  const pending = new Map<string, Promise<unknown>>();
  // Serialize read/modify/write, including expiry, per account/day/package.
  // A failed write never poisons the queue or gets published as saved Redux data.
  function update(userId: string, day: string, quizId: string, change: (attempt: DailyGameAttempt | null) => DailyGameAttempt | null) {
    const key = attemptStorageKey(userId, day, quizId);
    const request = (pending.get(key) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      const serialized = await storage.getItem(key);
      const existing = serialized === null ? null : parseAttempt(serialized, userId, day, quizId);
      const next = change(existing);
      if (next !== existing) await storage.setItem(key, JSON.stringify(next));
      return next;
    });
    pending.set(key, request);
    void request.finally(() => { if (pending.get(key) === request) pending.delete(key); }).catch(() => undefined);
    return request;
  }
  const load = (userId: string, day: string, quizId: string = DAILY_GAME.id) => update(userId, day, quizId,
    (attempt) => attempt ? finishExpiredAttempt(attempt, now()) : null);
  return {
    now, load,
    start: async (userId, day, quizId = DAILY_GAME.id) => {
      // Capture the click's time before storage I/O, never on page mount/focus.
      const startedAt = now();
      const result = await update(userId, day, quizId, (attempt) => attempt
        ? finishExpiredAttempt(attempt, now()) : startAttempt(userId, day, startedAt, quizId));
      return result!;
    },
    answer: (userId, day, question, option, quizId = DAILY_GAME.id) => update(userId, day, quizId,
      (attempt) => attempt ? acceptAnswer(attempt, question, option, now()) : null),
  };
}

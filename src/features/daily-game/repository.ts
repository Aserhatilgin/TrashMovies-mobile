import { acceptAnswer, attemptStorageKey, DAILY_GAME, finishExpiredAttempt, parseAttempt, startAttempt, type DailyGameAttempt } from './model.ts';
import { parseDailyGamePackage, type DailyGameQuestionPackage } from './questionPackage.ts';
import { istanbulDate } from '../../utils/istanbulDate.ts';

export interface GameStorage {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<unknown>;
}
export interface DailyGameRepository {
  now: () => number;
  load: (userId: string, day: string, quizId?: string) => Promise<DailyGameAttempt | null>;
  start: (userId: string, day: string, quizId?: string) => Promise<DailyGameAttempt>;
  answer: (userId: string, day: string, question: number, option: number, quizId?: string) => Promise<DailyGameAttempt | null>;
  restoreRound: (userId: string, fallback?: DailyGameQuestionPackage) => Promise<DailyGameRound | null>;
  startRound: (userId: string, questionPackage: DailyGameQuestionPackage, startedAt: number) => Promise<DailyGameRound>;
}

export interface DailyGameRound {
  questionPackage: DailyGameQuestionPackage;
  attempt: DailyGameAttempt;
}

const savedPackageKey = (userId: string): string => '@trashmovies/daily-game/current/v1/' + encodeURIComponent(userId);

export function createDailyGameRepository(storage: GameStorage, now: () => number = Date.now): DailyGameRepository {
  const pending = new Map<string, Promise<unknown>>();
  // Serialize snapshot and attempt operations for each account, including expiry and restore.
  function serialize<T>(userId: string, operation: () => Promise<T>): Promise<T> {
    const request = (pending.get(userId) ?? Promise.resolve()).catch(() => undefined).then(operation);
    pending.set(userId, request);
    void request.finally(() => { if (pending.get(userId) === request) pending.delete(userId); }).catch(() => undefined);
    return request;
  }

  async function update(userId: string, day: string, quizId: string, change: (attempt: DailyGameAttempt | null) => DailyGameAttempt | null) {
    const key = attemptStorageKey(userId, day, quizId);
    const serialized = await storage.getItem(key);
    const existing = serialized === null ? null : parseAttempt(serialized, userId, day, quizId);
    const next = change(existing);
    if (next !== existing) await storage.setItem(key, JSON.stringify(next));
    return next;
  }

  const readAttempt = (userId: string, day: string, quizId: string) => update(userId, day, quizId,
    (attempt) => attempt ? finishExpiredAttempt(attempt, now()) : null);

  async function readRound(userId: string): Promise<DailyGameRound | null> {
    const serialized = await storage.getItem(savedPackageKey(userId));
    if (serialized === null) return null;
    const value: unknown = JSON.parse(serialized);
    if (typeof value !== 'object' || value === null || !('day' in value) || typeof value.day !== 'string') {
      throw new Error('Invalid saved daily game package.');
    }
    const questionPackage = parseDailyGamePackage(value, value.day);
    const attempt = await readAttempt(userId, questionPackage.day, questionPackage.game.id);
    return attempt ? { questionPackage, attempt } : null;
  }

  return {
    now,
    load: (userId, day, quizId = DAILY_GAME.id) => serialize(userId, () => readAttempt(userId, day, quizId)),
    start: (userId, day, quizId = DAILY_GAME.id) => {
      const startedAt = now();
      return serialize(userId, async () => (await update(userId, day, quizId, (attempt) => attempt
        ? finishExpiredAttempt(attempt, now()) : startAttempt(userId, day, startedAt, quizId)))!);
    },
    answer: (userId, day, question, option, quizId = DAILY_GAME.id) => serialize(userId,
      () => update(userId, day, quizId, (attempt) => attempt ? acceptAnswer(attempt, question, option, now()) : null)),
    restoreRound: (userId, fallback) => serialize(userId, async () => {
      const current = await readRound(userId);
      if (!fallback || current?.attempt.completedAt === null || current?.attempt.quizId === fallback.game.id) return current;
      // Older builds saved the attempt on its own. Adopt it once the package is available.
      const attempt = await readAttempt(userId, fallback.day, fallback.game.id);
      if (!attempt) return current;
      await storage.setItem(savedPackageKey(userId), JSON.stringify(fallback));
      return { questionPackage: fallback, attempt };
    }),
    startRound: (userId, questionPackage, startedAt) => {
      const { day, game: { id: quizId } } = questionPackage;
      if (istanbulDate(new Date(startedAt)) !== day) return Promise.reject(new Error('Daily game start does not match the package date.'));
      return serialize(userId, async () => {
        const current = await readRound(userId);
        if (current?.attempt.completedAt === null || current?.attempt.quizId === quizId) return current;
        // Write the snapshot first so every persisted start can be restored without the network.
        await storage.setItem(savedPackageKey(userId), JSON.stringify(questionPackage));
        const attempt = (await update(userId, day, quizId, (existing) => existing
          ? finishExpiredAttempt(existing, now()) : startAttempt(userId, day, startedAt, quizId)))!;
        return { questionPackage, attempt };
      });
    },
  };
}

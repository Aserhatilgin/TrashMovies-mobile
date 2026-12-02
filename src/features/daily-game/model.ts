import { istanbulDate } from '../../utils/istanbulDate.ts';
import type { DailyGameQuestionPackage } from './questionPackage.ts';

// Legacy prototype identity and fixed round rules. Published attempts supply their own quiz ID.
// Film credits: https://catalog.afi.com/Film/62884-THE-ROOM
export const DAILY_GAME = {
  id: 'the-room-v1',
  durationMs: 60_000,
  answerLockMs: 350,
  questions: [
    { id: 'director', correctOption: 0 },
    { id: 'actor', correctOption: 1 },
    { id: 'decade', correctOption: 2 },
    { id: 'language', correctOption: 0 },
    { id: 'runtime', correctOption: 1 },
  ],
} as const;

export interface DailyGameAnswer { option: number; answeredAt: number }
export interface DailyGameAttempt {
  version: 1;
  quizId: string;
  userId: string;
  day: string;
  startedAt: number;
  deadlineAt: number;
  answers: DailyGameAnswer[];
  completedAt: number | null;
}

export function startAttempt(userId: string, day: string, now: number, quizId: string = DAILY_GAME.id): DailyGameAttempt {
  return { version: 1, quizId, userId, day, startedAt: now,
    deadlineAt: now + DAILY_GAME.durationMs, answers: [], completedAt: null };
}

export function finishExpiredAttempt(attempt: DailyGameAttempt, now: number): DailyGameAttempt {
  if (attempt.completedAt !== null || now < attempt.deadlineAt) return attempt;
  return { ...attempt, completedAt: attempt.deadlineAt };
}

export function acceptAnswer(attempt: DailyGameAttempt, question: number, option: number, now: number): DailyGameAttempt {
  const current = finishExpiredAttempt(attempt, now);
  const last = current.answers.at(-1);
  if (current.completedAt !== null || question !== current.answers.length
    || !Number.isInteger(option) || option < 0 || option > 2
    || now < current.startedAt || (last && now - last.answeredAt < DAILY_GAME.answerLockMs)) return current;
  const answers = [...current.answers, { option, answeredAt: now }];
  return { ...current, answers, completedAt: answers.length === DAILY_GAME.questions.length ? now : null };
}

export function remainingSeconds(attempt: DailyGameAttempt, now: number): number {
  return attempt.completedAt !== null ? 0 : Math.max(0, Math.ceil((attempt.deadlineAt - now) / 1000));
}

export function gameResult(
  attempt: DailyGameAttempt,
  questions: Readonly<DailyGameQuestionPackage['game']['questions']> = DAILY_GAME.questions,
): { correct: number; incorrect: number; unanswered: number } {
  const correct = attempt.answers.filter((answer, index) => answer.option === questions[index].correctOption).length;
  return { correct, incorrect: attempt.answers.length - correct, unanswered: questions.length - attempt.answers.length };
}

export function attemptStorageKey(userId: string, day: string, quizId: string = DAILY_GAME.id): string {
  const accountDay = encodeURIComponent(userId) + '/' + day;
  return quizId === DAILY_GAME.id ? '@trashmovies/daily-game/v1/' + accountDay
    : '@trashmovies/daily-game/v2/' + accountDay + '/' + encodeURIComponent(quizId);
}

// Never treat an unreadable record as a new attempt: that would reset its timer.
export function parseAttempt(serialized: string, userId: string, day: string, quizId: string = DAILY_GAME.id): DailyGameAttempt {
  const raw: unknown = JSON.parse(serialized);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Invalid daily game attempt.');
  const value = raw as Record<string, unknown>;
  if (value.version !== 1 || value.quizId !== quizId || value.userId !== userId || value.day !== day
    || !Number.isSafeInteger(value.startedAt) || !Number.isSafeInteger(value.deadlineAt)
    || (value.startedAt as number) < 0 || value.deadlineAt !== (value.startedAt as number) + DAILY_GAME.durationMs
    || istanbulDate(new Date(value.startedAt as number)) !== day
    || !Array.isArray(value.answers) || value.answers.length > DAILY_GAME.questions.length
    || !(value.completedAt === null || Number.isSafeInteger(value.completedAt))) throw new Error('Invalid daily game attempt.');
  let previous = (value.startedAt as number) - DAILY_GAME.answerLockMs;
  for (const answer of value.answers as unknown[]) {
    if (typeof answer !== 'object' || answer === null) throw new Error('Invalid daily game answer.');
    const item = answer as Record<string, unknown>;
    if (!Number.isInteger(item.option) || (item.option as number) < 0 || (item.option as number) > 2
      || !Number.isSafeInteger(item.answeredAt) || (item.answeredAt as number) < (value.startedAt as number)
      || (item.answeredAt as number) >= (value.deadlineAt as number)
      || (item.answeredAt as number) - previous < DAILY_GAME.answerLockMs) throw new Error('Invalid daily game answer.');
    previous = item.answeredAt as number;
  }
  const complete = value.answers.length === DAILY_GAME.questions.length;
  if ((complete && value.completedAt !== previous)
    || (!complete && value.completedAt !== null && value.completedAt !== value.deadlineAt)) throw new Error('Invalid daily game completion.');
  return value as unknown as DailyGameAttempt;
}

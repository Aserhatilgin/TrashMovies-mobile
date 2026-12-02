import { DAILY_GAME } from './model.ts';

export type DailyGameQuestionId = typeof DAILY_GAME.questions[number]['id'];
export type DailyGameOptionIndex = 0 | 1 | 2;

export interface DailyGameQuestionDefinition {
  id: DailyGameQuestionId;
  correctOption: DailyGameOptionIndex;
}

type QuestionDefinitions<Questions extends readonly unknown[]> = {
  -readonly [Index in keyof Questions]: DailyGameQuestionDefinition;
};

export interface DailyGameQuestionCopy {
  prompt: string;
  options: [string, string, string];
  explanation: string;
}

export interface DailyGameQuestionPackage {
  day: string;
  tmdbId: number;
  game: Pick<typeof DAILY_GAME, 'durationMs' | 'answerLockMs'> & {
    id: string;
    questions: QuestionDefinitions<typeof DAILY_GAME.questions>;
  };
  copy: {
    film: string;
    questions: Record<DailyGameQuestionId, DailyGameQuestionCopy>;
  };
}

export const dailyGamePackageId = (day: string, tmdbId: number): string => `tmdb-v1-${day}-${tmdbId}`;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function optionKey(option: string): string {
  // Match the publication RPC without relying on a database or device locale.
  return option.trim().replace(/[A-Z]/g, (letter) => letter.toLowerCase());
}

export function parseDailyGamePackage(value: unknown, day: string): DailyGameQuestionPackage {
  const invalid = (): never => { throw new Error('Invalid daily game package.'); };
  if (!isRecord(value) || value.day !== day || typeof value.tmdbId !== 'number'
    || !Number.isSafeInteger(value.tmdbId) || value.tmdbId < 1
    || !isRecord(value.game) || value.game.id !== dailyGamePackageId(day, value.tmdbId)
    || value.game.durationMs !== DAILY_GAME.durationMs || value.game.answerLockMs !== DAILY_GAME.answerLockMs
    || !Array.isArray(value.game.questions) || value.game.questions.length !== DAILY_GAME.questions.length
    || !isRecord(value.copy) || !isText(value.copy.film) || !isRecord(value.copy.questions)) return invalid();

  for (const [index, { id }] of DAILY_GAME.questions.entries()) {
    const definition: unknown = value.game.questions[index];
    const copy = value.copy.questions[id];
    if (!isRecord(definition) || definition.id !== id
      || (definition.correctOption !== 0 && definition.correctOption !== 1 && definition.correctOption !== 2)
      || !isRecord(copy) || !isText(copy.prompt) || !isText(copy.explanation)
      || !Array.isArray(copy.options) || copy.options.length !== 3 || !copy.options.every(isText)
      || new Set(copy.options.map(optionKey)).size !== 3) return invalid();
  }
  return value as unknown as DailyGameQuestionPackage;
}

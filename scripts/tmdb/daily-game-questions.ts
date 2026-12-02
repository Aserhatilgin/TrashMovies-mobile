import { DAILY_GAME } from '../../src/features/daily-game/model.ts';
import {
  dailyGamePackageId,
  type DailyGameQuestionCopy,
  type DailyGameQuestionDefinition,
  type DailyGameQuestionId,
  type DailyGameQuestionPackage,
} from '../../src/features/daily-game/questionPackage.ts';
import { asNonBlankString, isValidDate } from './normalize-movie.ts';
import { isRecord } from './tmdb-client.ts';
import type { TmdbMovieCandidate, TmdbMovieCredits } from './types.ts';

export interface DailyGameQuestionInput {
  day: string;
  tmdbId: number;
  details: TmdbMovieCandidate;
  credits: TmdbMovieCredits;
}

interface QuestionIssue {
  template: DailyGameQuestionId | null;
  field: string;
  reason: 'missing_or_invalid' | 'insufficient_distractors';
}

export type DailyGameQuestionResult =
  | { status: 'ready'; package: DailyGameQuestionPackage }
  | { status: 'incomplete'; day: string; tmdbId: number; issues: QuestionIssue[] };

interface Candidate {
  prompt: string;
  correct: string;
  distractors: string[];
  explanation: string;
}

interface Person {
  id: number | null;
  name: string;
  nameKeys: string[];
}

const languages = new Intl.DisplayNames('tr', { type: 'language', fallback: 'none' });
const distractorLanguages = ['ar', 'de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'pt', 'tr'];

function keyOf(value: string): string {
  return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{P}\p{Z}]/gu, '');
}

function readPerson(record: Record<string, unknown>): Person | null {
  const name = asNonBlankString(record.name);
  if (!name || !keyOf(name)) return null;
  const id = typeof record.id === 'number' && Number.isSafeInteger(record.id) && record.id > 0
    ? record.id : null;
  const originalName = asNonBlankString(record.original_name);
  return { id, name, nameKeys: [keyOf(name), ...(originalName ? [keyOf(originalName)] : [])].filter(Boolean) };
}

function peopleExcept(people: Person[], excluded: Person[]): string[] {
  const ids = new Set<number>();
  const keys = new Set<string>();
  const add = (person: Person): void => {
    if (person.id !== null) ids.add(person.id);
    for (const key of person.nameKeys) keys.add(key);
  };
  excluded.forEach(add);
  return people.flatMap((person) => {
    if ((person.id !== null && ids.has(person.id)) || person.nameKeys.some((key) => keys.has(key))) return [];
    add(person);
    return [person.name];
  });
}

function charactersOf(value: unknown): string[] {
  const character = asNonBlankString(value);
  const qualifiers = /^(?:voice|uncredited|credit only|archive footage|as .+|young(?:er)?|old(?:er)?|adult|child)$/i;
  return character?.replace(/\(([^)]*)\)/g, (_match, label: string) => qualifiers.test(label.trim()) ? '' : ` / ${label} `)
    .split(/\s*(?:[/;|,&]|\n)\s*/u)
    .map((label) => label.trim()).filter((label) => keyOf(label)) ?? [];
}

function directorQuestion(crew: Record<string, unknown>[], people: Person[]): Candidate | null {
  const directors = crew.flatMap((record) => {
    const person = readPerson(record);
    const job = asNonBlankString(record.job);
    return person && job && /^(?:co[- ]?)?director$/i.test(job) ? [person] : [];
  });
  if (directors.length === 0) return null;
  const correct = directors[0].name;
  return {
    prompt: 'Bu filmi kim yönetti?',
    correct,
    distractors: peopleExcept(people, directors),
    explanation: `TMDB, ${correct} adını yönetmen olarak listeliyor.`,
  };
}

function actorQuestion(cast: Record<string, unknown>[]): Candidate | null {
  const actors = cast.flatMap((record) => {
    const person = readPerson(record);
    const characters = charactersOf(record.character);
    return person && characters.length ? [{ ...person, characters, roleKeys: characters.map(keyOf) }] : [];
  });
  let firstCandidate: Candidate | null = null;
  for (const actor of actors) {
    const coPerformers = actors.filter(({ roleKeys }) => roleKeys.some((key) => actor.roleKeys.includes(key)));
    const character = actor.characters[0];
    const candidate = {
      prompt: `“${character}” karakterini hangi oyuncu canlandırıyor?`,
      correct: actor.name,
      distractors: peopleExcept(actors, coPerformers),
      explanation: `TMDB oyuncu kadrosunda ${actor.name}, “${character}” rolüyle yer alıyor.`,
    };
    if (candidate.distractors.length >= 2) return candidate;
    firstCandidate ??= candidate;
  }
  return firstCandidate;
}

function decadeQuestion(value: unknown): Candidate | null {
  if (typeof value !== 'string' || !isValidDate(value)) return null;
  const year = Number(value.slice(0, 4));
  const decade = Math.floor(year / 10) * 10;
  const label = (start: number): string => `${start}–${start + 9}`;
  return {
    prompt: 'Film hangi on yılda gösterime girdi?',
    correct: label(decade),
    distractors: [-2, -1, 1, 2].map((offset) => decade + offset * 10)
      .filter((start) => start >= 0 && start < 10_000).map(label),
    explanation: `TMDB çıkış yılı ${year}.`,
  };
}

function languageQuestion(value: unknown): Candidate | null {
  const code = asNonBlankString(value)?.toLowerCase();
  if (!code || !/^[a-z]{2,3}$/.test(code) || code === 'und') return null;
  const correct = languages.of(code);
  if (!correct) return null;
  return {
    prompt: 'Filmin orijinal dili nedir?',
    correct,
    distractors: distractorLanguages.flatMap((language) => languages.of(language) ?? []),
    explanation: `TMDB orijinal dili ${correct} olarak gösteriyor.`,
  };
}

function runtimeQuestion(value: unknown): Candidate | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return null;
  const start = Math.floor(value / 10) * 10;
  if (!Number.isSafeInteger(start + 9)) return null;
  const label = (minutes: number): string => `${minutes}–${minutes + 9} dakika`;
  return {
    prompt: 'Filmin süresi hangi aralıktadır?',
    correct: label(start),
    distractors: [-2, -1, 1, 2].map((offset) => start + offset * 10)
      .filter((minutes) => minutes >= 0 && Number.isSafeInteger(minutes + 9)).map(label),
    explanation: `TMDB film süresini ${value} dakika olarak veriyor.`,
  };
}

function ordered(values: string[], seed: string): string[] {
  const ranked = values.map((value) => {
    let hash = 2166136261;
    const key = `${seed}|${value}`;
    for (let index = 0; index < key.length; index++) {
      hash = Math.imul(hash ^ key.charCodeAt(index), 16777619);
    }
    return { value, rank: hash >>> 0 };
  });
  return ranked.sort((a, b) => a.rank - b.rank || (a.value < b.value ? -1 : a.value > b.value ? 1 : 0))
    .map(({ value }) => value);
}

function makeQuestion(
  id: DailyGameQuestionId, field: string, candidate: Candidate | null, seed: string,
): { definition: DailyGameQuestionDefinition; copy: DailyGameQuestionCopy } | { issue: QuestionIssue } {
  if (!candidate) return { issue: { template: id, field, reason: 'missing_or_invalid' } };
  const labels = new Set([keyOf(candidate.correct)]);
  const distractors = ordered(candidate.distractors, `${seed}|${id}|distractors`).filter((choice) => {
    const key = keyOf(choice);
    if (labels.has(key)) return false;
    labels.add(key);
    return true;
  });
  if (distractors.length < 2) return { issue: { template: id, field, reason: 'insufficient_distractors' } };
  const [first, second, third] = ordered([candidate.correct, ...distractors.slice(0, 2)], `${seed}|${id}|options`);
  const correctOption = first === candidate.correct ? 0 : second === candidate.correct ? 1 : 2;
  return {
    definition: { id, correctOption },
    copy: { prompt: candidate.prompt, options: [first, second, third], explanation: candidate.explanation },
  };
}

export function generateDailyGameQuestions({ day, tmdbId, details, credits }: DailyGameQuestionInput): DailyGameQuestionResult {
  if (!isValidDate(day) || Number(day.slice(0, 4)) === 0) throw new Error('Expected an Istanbul calendar date in YYYY-MM-DD format.');
  if (!Number.isSafeInteger(tmdbId) || tmdbId < 1) throw new Error('Expected a positive integer TMDB movie ID.');
  if ([details.id, credits.id].some((id) => id !== undefined && id !== tmdbId)) {
    throw new Error('TMDB data does not match the scheduled movie ID.');
  }

  const film = asNonBlankString(details.title) ?? asNonBlankString(details.original_title);
  const crew = Array.isArray(credits.crew) ? credits.crew.filter(isRecord) : [];
  const cast = Array.isArray(credits.cast) ? credits.cast.filter(isRecord) : [];
  const people = [...crew, ...cast].flatMap((record) => readPerson(record) ?? []);
  const gameId = dailyGamePackageId(day, tmdbId);

  const director = makeQuestion('director', 'credits.crew', directorQuestion(crew, people), gameId);
  const actor = makeQuestion('actor', 'credits.cast', actorQuestion(cast), gameId);
  const decade = makeQuestion('decade', 'details.release_date', decadeQuestion(details.release_date), gameId);
  const language = makeQuestion('language', 'details.original_language', languageQuestion(details.original_language), gameId);
  const runtime = makeQuestion('runtime', 'details.runtime', runtimeQuestion(details.runtime), gameId);

  if (!film || 'issue' in director || 'issue' in actor || 'issue' in decade || 'issue' in language || 'issue' in runtime) {
    const issues = [director, actor, decade, language, runtime].flatMap((result) => 'issue' in result ? [result.issue] : []);
    if (!film) issues.push({ template: null, field: 'details.title / details.original_title', reason: 'missing_or_invalid' });
    return { status: 'incomplete', day, tmdbId, issues };
  }

  return {
    status: 'ready',
    package: {
      day,
      tmdbId,
      game: {
        id: gameId,
        durationMs: DAILY_GAME.durationMs,
        answerLockMs: DAILY_GAME.answerLockMs,
        questions: [director.definition, actor.definition, decade.definition, language.definition, runtime.definition],
      },
      copy: { film, questions: { director: director.copy, actor: actor.copy, decade: decade.copy, language: language.copy, runtime: runtime.copy } },
    },
  };
}

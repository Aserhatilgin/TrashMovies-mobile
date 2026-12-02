import assert from 'node:assert/strict';
import test from 'node:test';
import type { currentLang } from '../../src/constants/Translations.ts';
import { acceptAnswer, DAILY_GAME, gameResult, startAttempt } from '../../src/features/daily-game/model.ts';
import type { DailyGameQuestionId } from '../../src/features/daily-game/questionPackage.ts';
import { generateDailyGameQuestions, type DailyGameQuestionInput } from './daily-game-questions.ts';

const calendar = [
  {
    day: '2026-12-02', tmdbId: 135812, title: 'Dracula 3D', releaseDate: '2012-11-09', runtime: 110,
    director: 'Dario Argento', expectedDecade: '2010–2019', expectedRuntime: '110–119 dakika',
    cast: [['Thomas Kretschmann', 'Dracula'], ['Asia Argento', 'Lucy'], ['Rutger Hauer', 'Abraham van Helsing']],
  },
  {
    day: '2026-12-01', tmdbId: 19766, title: 'Inspector Gadget 2', releaseDate: '2003-03-11', runtime: 89,
    director: 'Alex Zamm', expectedDecade: '2000–2009', expectedRuntime: '80–89 dakika',
    cast: [['French Stewart', 'John Brown / Inspector Gadget'], ['Elaine Hendrix', 'G2'], ['Tony Martin', 'Sanford Scolex / Dr. Claw']],
  },
  {
    day: '2026-11-30', tmdbId: 11692, title: 'The Adventures of Pluto Nash', releaseDate: '2002-08-16', runtime: 95,
    director: 'Ron Underwood', expectedDecade: '2000–2009', expectedRuntime: '90–99 dakika',
    cast: [['Eddie Murphy', 'Pluto Nash'], ['Randy Quaid', 'Bruno'], ['Rosario Dawson', 'Dina Lake']],
  },
];

function inputFor(film: typeof calendar[number]): DailyGameQuestionInput {
  return {
    day: film.day, tmdbId: film.tmdbId,
    details: { id: film.tmdbId, title: film.title, release_date: film.releaseDate, original_language: 'en', runtime: film.runtime },
    credits: {
      id: film.tmdbId,
      crew: [{ name: film.director, job: 'Director' }],
      cast: film.cast.map(([name, character]) => ({ name, character })),
    },
  };
}

for (const film of calendar) {
  test(`${film.title} produces five repeatable questions and scores in the prototype model`, () => {
    const input = inputFor(film);
    const originalInput = structuredClone(input);
    const result = generateDailyGameQuestions(input);
    assert.deepEqual(result, generateDailyGameQuestions(originalInput));
    assert.deepEqual(input, originalInput);
    assert.equal(result.status, 'ready');
    const { day, tmdbId, game, copy } = result.package;
    assert.equal(day, film.day);
    assert.equal(tmdbId, film.tmdbId);
    assert.equal(copy.film, film.title);
    assert.deepEqual(game.questions.map(({ id }) => id), DAILY_GAME.questions.map(({ id }) => id));
    assert.equal(game.durationMs, DAILY_GAME.durationMs);
    assert.equal(game.answerLockMs, DAILY_GAME.answerLockMs);

    const expected: Record<DailyGameQuestionId, string> = {
      director: film.director, actor: film.cast[0][0], decade: film.expectedDecade,
      language: 'İngilizce', runtime: film.expectedRuntime,
    };
    const questionCopy: typeof currentLang.dailyGame.questions = copy.questions;
    const start = Date.parse(`${day}T10:00:00Z`);
    let attempt = startAttempt('test-user', day, start);
    game.questions.forEach(({ id, correctOption }, index) => {
      const { options, prompt, explanation } = questionCopy[id];
      assert.ok(prompt && explanation);
      assert.equal(options.length, 3);
      assert.equal(new Set(options).size, 3);
      assert.equal(options[correctOption], expected[id]);
      assert.equal(options.filter((option) => option === expected[id]).length, 1);
      const selected = index === 0 ? (correctOption + 1) % options.length : correctOption;
      attempt = acceptAnswer(attempt, index, selected, start + game.answerLockMs * index);
    });
    assert.deepEqual(gameResult(attempt, game.questions), { correct: 4, incorrect: 1, unanswered: 0 });
  });
}

test('co-directors, actors of the same character and duplicate people cannot be distractors', () => {
  const input = inputFor(calendar[0]);
  input.credits = {
    crew: [
      { id: 1, name: 'Director One', job: 'Director' },
      { id: 2, name: 'Director Two', job: 'Co-Director' },
      { id: 2, name: 'Director Two Alias', job: 'Writer' },
      { name: 'DIRECTOR ONE', job: 'Producer' },
    ],
    cast: [
      { id: 3, name: 'Actor One', character: 'Dracula (Count Dracula)' },
      { id: 4, name: 'Actor Two', original_name: 'Actor Two Alias', character: 'COUNT DRACULA (voice)' },
      { id: 4, name: 'Actor Two Alternate Credit', character: 'Innkeeper' },
      { name: 'Actor Two Alias', character: 'Doctor' },
      { id: 5, name: 'Actor Three', character: 'Lucy' },
      { id: 5, name: 'Actor Three Alias', character: 'Van Helsing' },
      { id: 6, name: 'Actor Four', character: 'Mina' },
    ],
  };
  const generated = generateDailyGameQuestions(input);
  assert.equal(generated.status, 'ready');
  const { director, actor } = generated.package.copy.questions;
  assert.ok(director.options.includes('Director One'));
  assert.ok(director.options.every((option) => !['Director Two', 'Director Two Alias', 'DIRECTOR ONE'].includes(option)));
  assert.match(actor.prompt, /“Dracula”/);
  assert.deepEqual(new Set(actor.options), new Set(['Actor One', 'Actor Three', 'Actor Four']));
});

test('missing or invalid source fields identify every affected template', () => {
  const result = generateDailyGameQuestions({
    day: '2026-12-02', tmdbId: 135812,
    details: { title: 'Dracula 3D', release_date: '2012-02-30', original_language: 'und', runtime: 0 }, credits: {},
  });
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(result.issues, [
    { template: 'director', field: 'credits.crew', reason: 'missing_or_invalid' },
    { template: 'actor', field: 'credits.cast', reason: 'missing_or_invalid' },
    { template: 'decade', field: 'details.release_date', reason: 'missing_or_invalid' },
    { template: 'language', field: 'details.original_language', reason: 'missing_or_invalid' },
    { template: 'runtime', field: 'details.runtime', reason: 'missing_or_invalid' },
  ]);
});

test('a sparse cast and crew report insufficient distractors instead of inventing people', () => {
  const input = inputFor(calendar[0]);
  input.credits = {
    crew: [{ id: 1, name: 'One', job: 'Director' }, { id: 2, name: 'Two', job: 'Director' }],
    cast: [{ id: 1, name: 'One', character: 'Dracula' }, { id: 2, name: 'Two', character: 'Dracula (voice)' }],
  };
  const result = generateDailyGameQuestions(input);
  assert.equal(result.status, 'incomplete');
  assert.deepEqual(result.issues.map(({ template, reason }) => [template, reason]), [
    ['director', 'insufficient_distractors'], ['actor', 'insufficient_distractors'],
  ]);
});

test('an invalid calendar day or mismatched TMDB movie cannot produce a package', () => {
  const input = inputFor(calendar[0]);
  assert.throws(() => generateDailyGameQuestions({ ...input, day: '2026-02-30' }), /calendar date/);
  assert.throws(() => generateDailyGameQuestions({ ...input, tmdbId: 0 }), /positive integer/);
  assert.throws(() => generateDailyGameQuestions({ ...input, credits: { id: 11692 } }), /scheduled movie ID/);
});

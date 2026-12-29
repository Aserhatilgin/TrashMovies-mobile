import assert from 'node:assert/strict';
import test from 'node:test';
import { formatScheduledDate } from '../../utils/istanbulDate.ts';
import {
  appendHistory, historyPageSize, isAttemptId, parseGameHistory, parseGameResult,
} from './gameHistory.ts';

const item = {
  attemptId: 'c6bff667-992b-4de4-bda4-11466b96d1ef',
  awardedAt: '2026-12-29T21:00:03.123456+00:00',
  playDay: '2026-12-29', gameKey: 'daily_game', film: 'Film',
  points: 40, correct: 2, incorrect: 1, unanswered: 2,
};

test('the Istanbul play day survives midnight and the cursor retains microseconds', () => {
  const page = parseGameHistory({ items: [{ ...item, review: ['private'] }], hasMore: false });
  assert.deepEqual(page.items, [item]);
  assert.equal(formatScheduledDate(page.items[0].playDay), '29 Aralık 2026');
  assert.equal(page.items[0].awardedAt, item.awardedAt);
  assert.deepEqual(parseGameHistory({ items: [], hasMore: false }).items, []);
});

test('page boundaries preserve ordering, zero scores and unique attempts', () => {
  const items = Array.from({ length: historyPageSize }, (_, index) => ({
    ...item, attemptId: item.attemptId.slice(0, -2) + String(99 - index),
  }));
  const page = parseGameHistory({ items, hasMore: true });
  const last = { ...item, correct: 0, incorrect: 0, unanswered: 5, points: 0 };
  const more = parseGameHistory({ items: [last], hasMore: false });
  assert.deepEqual(appendHistory(page.items, [items[19], ...more.items]), [...items, last]);
  assert.throws(() => appendHistory(page.items, page.items));
  assert.throws(() => parseGameHistory({ items: [item, item], hasMore: false }));
  assert.throws(() => parseGameHistory({ items: [], hasMore: true }));
});

test('a new game type is not constrained to the daily film or five-question rules', () => {
  const other = { ...item, gameKey: 'other', film: null, points: 10, correct: 1, incorrect: 0, unanswered: 0 };
  assert.deepEqual(parseGameHistory({ items: [other], hasMore: false }).items, [other]);
});

test('invalid IDs, counts and inconsistent daily awards fail closed', () => {
  assert.equal(isAttemptId(item.attemptId), true);
  assert.equal(isAttemptId('not-a-uuid'), false);
  for (const bad of [{ attemptId: 'x' }, { awardedAt: 'invalid' }, { film: null }, { correct: -1 },
    { unanswered: 0 }, { points: 100 }]) {
    assert.throws(() => parseGameHistory({ items: [{ ...item, ...bad }], hasMore: false }));
  }
});

test('the result accepts only a completed review for the requested attempt', () => {
  const round = {
    ...item, today: '2026-12-30', serverNow: item.awardedAt, deadlineAt: item.awardedAt,
    questionCount: 5, answeredCount: 3, revision: 4,
  };
  const result = {
    ...round, status: 'completed', finishReason: 'expired',
    review: [0, 0, 1, null, null].map((selectedOption, i) => ({
      position: i + 1, questionId: String(i), prompt: 'Question', options: ['A', 'B', 'C'],
      correctOption: 0, selectedOption, explanation: 'Explanation',
    })),
  };
  assert.equal(parseGameResult(result, item.attemptId)?.review[3].selectedOption, null);
  assert.equal(parseGameResult(result, item.attemptId.toUpperCase())?.points, 40);
  assert.equal(parseGameResult({ status: 'not_found', serverNow: item.awardedAt }, item.attemptId), null);
  assert.throws(() => parseGameResult(result, 'another-attempt'));
  assert.throws(() => parseGameResult({ ...round, status: 'expired_pending' }, item.attemptId));
  assert.throws(() => parseGameResult({ ...round, status: 'active', question: result.review[3] }, item.attemptId));
});

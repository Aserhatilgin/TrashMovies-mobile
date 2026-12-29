type Options = [string, string, string];
export interface ScoredQuestion {
  position: number;
  questionId: string;
  prompt: string;
  options: Options;
}
export interface ScoredReview extends ScoredQuestion {
  selectedOption: number | null;
  correctOption: number;
  explanation: string;
}
export interface GameProgress {
  totalPoints: number;
  level: number;
  title: string;
  levelThreshold: number;
  nextLevelThreshold: number | null;
  pointsToNextLevel: number;
}
export type GameIssue = 'network' | 'session' | 'load' | 'save' | 'backendUnavailable';
export type GameAvailability = 'legacy' | 'activation_pending' | 'paused' | 'package_missing';
type AnswerStatus = 'accepted' | 'stale_question' | 'request_conflict' | 'invalid_answer' | 'closed';
interface GameTime { serverNow: number }
interface ScoredRound extends GameTime {
  attemptId: string;
  playDay: string;
  today: string;
  film: string;
  questionCount: number;
  deadlineAt: number;
  answeredCount: number;
  revision: number;
  answerStatus?: AnswerStatus;
}
export interface CompletedGame extends ScoredRound {
  status: 'completed';
  finishReason: 'answered_all' | 'expired';
  correct: number;
  incorrect: number;
  unanswered: number;
  points: number;
  review: ScoredReview[];
}
export type ScoredGameSnapshot =
  | (GameTime & { status: 'unavailable'; today: string; availability: GameAvailability })
  | (GameTime & { status: 'ready'; today: string; film: string; questionCount: number; durationSeconds: number })
  | (GameTime & { status: 'day_changed'; today: string })
  | (GameTime & { status: 'not_found' })
  | (ScoredRound & { status: 'active'; question: ScoredQuestion })
  | (ScoredRound & { status: 'expired_pending' })
  | CompletedGame;

export function isGameAttempt(snapshot: ScoredGameSnapshot | null): snapshot is Extract<ScoredGameSnapshot, ScoredRound> {
  return snapshot !== null && 'attemptId' in snapshot;
}

export interface ServerGameClock {
  serverNow: number;
  observedAt: number;
}
export function estimatedServerTime({ serverNow, observedAt }: ServerGameClock, monotonicNow: number): number {
  return serverNow + Math.max(0, monotonicNow - observedAt);
}

// The server scopes the idempotency key to the attempt. Deriving it from the
// rendered position and option makes a retry identical even on another device.
export function answerRequestId(position: number, option: number): string {
  return '00000000-0000-4000-8000-' + String(position * 10 + option).padStart(12, '0');
}

function invalid(): never { throw new Error('Invalid scored game response.'); }
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}
function text(value: unknown): string {
  return typeof value === 'string' && value.trim() ? value : invalid();
}
function count(value: unknown, max = Number.MAX_SAFE_INTEGER): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max ? value : invalid();
}
function time(value: unknown): number {
  const result = Date.parse(text(value));
  return Number.isFinite(result) ? result : invalid();
}
function day(value: unknown): string {
  const result = text(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) ? result : invalid();
}
function question(value: unknown): ScoredQuestion {
  const item = record(value);
  if (!Array.isArray(item.options) || item.options.length !== 3) return invalid();
  const position = count(item.position, 5);
  if (position < 1) return invalid();
  return {
    position, questionId: text(item.questionId), prompt: text(item.prompt),
    options: [text(item.options[0]), text(item.options[1]), text(item.options[2])],
  };
}

export function parseScoredGame(value: unknown): ScoredGameSnapshot {
  const item = record(value);
  const serverNow = time(item.serverNow);
  const { status } = item;
  if (status === 'not_found') return { status, serverNow };
  const today = day(item.today);
  if (status === 'day_changed') return { status, today, serverNow };
  if (status === 'unavailable') {
    const { availability } = item;
    if (availability !== 'legacy' && availability !== 'activation_pending'
      && availability !== 'paused' && availability !== 'package_missing') return invalid();
    return { status, today, serverNow, availability };
  }
  const film = text(item.film);
  const questionCount = count(item.questionCount, 5);
  if (questionCount !== 5) return invalid();
  if (status === 'ready') {
    if (item.durationSeconds !== 60) return invalid();
    return { status, today, serverNow, film, questionCount, durationSeconds: item.durationSeconds };
  }
  if (status !== 'active' && status !== 'expired_pending' && status !== 'completed') return invalid();
  const answeredCount = count(item.answeredCount, questionCount);
  const { answerStatus } = item;
  if (answerStatus !== undefined && answerStatus !== 'accepted' && answerStatus !== 'stale_question'
    && answerStatus !== 'request_conflict' && answerStatus !== 'invalid_answer' && answerStatus !== 'closed') return invalid();
  const round: ScoredRound = {
    today, serverNow, film, questionCount, attemptId: text(item.attemptId), playDay: day(item.playDay),
    deadlineAt: time(item.deadlineAt), answeredCount, revision: count(item.revision, questionCount + 1), answerStatus,
  };
  if (status === 'active') {
    const current = question(item.question);
    if (current.position !== answeredCount + 1) return invalid();
    return { ...round, status, question: current };
  }
  if (status === 'expired_pending') return { ...round, status };

  const { finishReason } = item;
  if ((finishReason !== 'answered_all' && finishReason !== 'expired')
    || !Array.isArray(item.review) || item.review.length !== questionCount) return invalid();
  const review = item.review.map((value: unknown, index): ScoredReview => {
    const row = record(value);
    const entry = question(row);
    if (entry.position !== index + 1) return invalid();
    return {
      ...entry, selectedOption: row.selectedOption === null ? null : count(row.selectedOption, 2),
      correctOption: count(row.correctOption, 2), explanation: text(row.explanation),
    };
  });
  const correct = count(item.correct, questionCount);
  const incorrect = count(item.incorrect, questionCount);
  const unanswered = count(item.unanswered, questionCount);
  if (correct + incorrect !== answeredCount || answeredCount + unanswered !== questionCount) return invalid();
  return { ...round, status, finishReason, correct, incorrect, unanswered, points: count(item.points, 100), review };
}

export function parseGameProgress(value: unknown): GameProgress {
  const item = record(value);
  const level = count(item.level, 7);
  const totalPoints = count(item.totalPoints);
  const levelThreshold = count(item.levelThreshold);
  const nextLevelThreshold = item.nextLevelThreshold === null ? null : count(item.nextLevelThreshold);
  if (level === 0 || totalPoints < levelThreshold || (nextLevelThreshold !== null && totalPoints >= nextLevelThreshold)) {
    return invalid();
  }
  return {
    level, title: text(item.title), totalPoints, levelThreshold, nextLevelThreshold,
    pointsToNextLevel: count(item.pointsToNextLevel),
  };
}

export interface GameRpcFailure { status?: number; code?: string }
export class GameRequestError extends Error {
  readonly issue: GameIssue;

  constructor(issue: GameIssue) {
    super(issue);
    this.issue = issue;
  }
}
export function classifyGameRpcFailure({ status, code }: GameRpcFailure, fallback: 'load' | 'save'): GameIssue {
  if (code === 'PGRST202') return 'backendUnavailable';
  if (status === 401 || status === 403 || code === '28000' || code === '42501') return 'session';
  if (status === 0 || status === 408 || status === 502 || status === 503 || status === 504) return 'network';
  return fallback;
}

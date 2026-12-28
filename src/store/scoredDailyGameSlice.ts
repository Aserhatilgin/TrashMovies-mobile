import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import {
  estimatedServerTime, GameRequestError, isGameAttempt, type GameIssue, type GameProgress, type ScoredGameSnapshot,
} from '../features/daily-game/scoredGame.ts';
import type { scoredGameService } from '../services/dailyGame';
import { clearAuth, setAuth } from './authSlice.ts';

export interface ScoredGameSession { userId: string; sessionGeneration: number }
interface AnswerCommand { attemptId: string; questionId: string; position: number; option: number }
type GameCommand = { kind: 'load'; attemptId: string | null } | { kind: 'start'; day: string }
  | { kind: 'sync'; attemptId: string } | ({ kind: 'answer' } & AnswerCommand);

interface ScoredState {
  userId: string | null;
  sessionGeneration: number;
  snapshot: ScoredGameSnapshot | null;
  viewAttemptId: string | null;
  observedAt: number;
  requestId: string | null;
  error: GameIssue | null;
  pendingAnswer: AnswerCommand | null;
  answerLockedUntil: number;
  progress: GameProgress | null;
  progressError: GameIssue | null;
  progressRequestId: string | null;
}
interface ScoredRoot {
  auth: { user: { id: string } | null; sessionGeneration: number };
  scoredDailyGame: ScoredState;
}
type Config = { state: ScoredRoot; extra: { scoredGameService: typeof scoredGameService }; rejectValue: GameIssue };

const empty = (userId: string | null = null, sessionGeneration = 0): ScoredState => ({
  userId, sessionGeneration, snapshot: null, viewAttemptId: null, observedAt: 0, requestId: null, error: null,
  pendingAnswer: null, answerLockedUntil: 0, progress: null, progressError: null, progressRequestId: null,
});

export function ownsScoredSession({ auth, scoredDailyGame }: ScoredRoot, request: ScoredGameSession): boolean {
  return auth.user?.id === request.userId && auth.sessionGeneration === request.sessionGeneration
    && scoredDailyGame.userId === request.userId && scoredDailyGame.sessionGeneration === request.sessionGeneration;
}

export const loadGameProgress = createAsyncThunk<GameProgress, ScoredGameSession & { force?: boolean }, Config>(
  'scoredDailyGame/progress',
  async ({ userId }, { extra, signal, rejectWithValue }) => {
    try {
      return await extra.scoredGameService.progress(userId, signal);
    } catch (error) {
      return rejectWithValue(error instanceof GameRequestError ? error.issue : 'load');
    }
  },
  { condition: (request, { getState }) => ownsScoredSession(getState(), request)
    && (request.force || getState().scoredDailyGame.progressRequestId === null) },
);

export const requestScoredGame = createAsyncThunk<
  { snapshot: ScoredGameSnapshot; observedAt: number }, ScoredGameSession & GameCommand & { viewAttemptId: string | null }, Config
>(
  'scoredDailyGame/request',
  async (request, { extra, signal, getState, requestId, dispatch, rejectWithValue }) => {
    const service = extra.scoredGameService;
    try {
      let snapshot: ScoredGameSnapshot;
      switch (request.kind) {
        case 'load': snapshot = await service.state(request.userId, request.attemptId, signal); break;
        case 'start': snapshot = await service.start(request.userId, request.day, signal); break;
        case 'sync': snapshot = await service.sync(request.userId, request.attemptId, signal); break;
        case 'answer':
          snapshot = await service.answer(request.attemptId, request.questionId, request.position, request.option, signal);
          break;
      }
      const observedAt = performance.now();
      const state = getState();
      if (!ownsScoredSession(state, request) || state.scoredDailyGame.requestId !== requestId) return rejectWithValue('session');
      const previous = state.scoredDailyGame.snapshot;
      if (snapshot.status === 'completed' && (previous?.status !== 'completed' || previous.attemptId !== snapshot.attemptId
        || state.scoredDailyGame.progressError)) {
        void dispatch(loadGameProgress({ userId: request.userId, sessionGeneration: request.sessionGeneration, force: true }));
      }
      return { snapshot, observedAt };
    } catch (error) {
      return rejectWithValue(error instanceof GameRequestError ? error.issue : request.kind === 'load' ? 'load' : 'save');
    }
  },
  { condition: (request, { getState }) => {
    const state = getState();
    const game = state.scoredDailyGame;
    if (!ownsScoredSession(state, request) || game.requestId !== null) return false;
    const { snapshot } = game;
    if (request.kind === 'load') return true;
    if (request.kind === 'start') return snapshot?.status === 'ready' && snapshot.today === request.day;
    if (request.kind === 'sync') return isGameAttempt(snapshot) && snapshot.attemptId === request.attemptId
      && snapshot.status !== 'completed';

    const previous = game.pendingAnswer;
    if (previous) return previous.attemptId === request.attemptId && previous.questionId === request.questionId
      && previous.position === request.position && previous.option === request.option;
    const now = performance.now();
    return snapshot?.status === 'active' && snapshot.attemptId === request.attemptId
      && snapshot.question.questionId === request.questionId && snapshot.question.position === request.position
      && Number.isInteger(request.option) && request.option >= 0 && request.option <= 2
      && now >= game.answerLockedUntil
      && estimatedServerTime({ serverNow: snapshot.serverNow, observedAt: game.observedAt }, now) < snapshot.deadlineAt;
  } },
);

const scoredDailyGameSlice = createSlice({
  name: 'scoredDailyGame',
  initialState: empty(),
  reducers: {},
  extraReducers: builder => builder
    .addCase(setAuth, (state, action) => state.userId === action.payload.id ? state : empty(action.payload.id, state.sessionGeneration + 1))
    .addCase(clearAuth, state => empty(null, state.sessionGeneration + 1))
    .addCase(requestScoredGame.pending, (state, { meta }) => {
      state.requestId = meta.requestId;
      state.error = null;
      if (meta.arg.kind === 'answer') {
        const { attemptId, questionId, position, option } = meta.arg;
        state.pendingAnswer = { attemptId, questionId, position, option };
      }
    })
    .addCase(requestScoredGame.fulfilled, (state, { payload, meta }) => {
      if (state.requestId !== meta.requestId) return;
      const { snapshot, observedAt } = payload;
      state.requestId = null;
      state.pendingAnswer = null;
      const previous = state.snapshot;
      if (isGameAttempt(previous) && isGameAttempt(snapshot)
        && previous.attemptId === snapshot.attemptId && snapshot.revision < previous.revision) return;
      state.snapshot = snapshot;
      state.viewAttemptId = meta.arg.viewAttemptId;
      state.observedAt = observedAt;
      if (isGameAttempt(snapshot) && snapshot.answerStatus === 'accepted') state.answerLockedUntil = observedAt + 350;
      if (isGameAttempt(snapshot) && (snapshot.answerStatus === 'invalid_answer' || snapshot.answerStatus === 'request_conflict')) {
        state.error = 'save';
      }
    })
    .addCase(requestScoredGame.rejected, (state, { payload, meta }) => {
      if (state.requestId !== meta.requestId) return;
      state.requestId = null;
      state.error = payload ?? 'load';
    })
    .addCase(loadGameProgress.pending, (state, { meta }) => {
      state.progressRequestId = meta.requestId;
      state.progressError = null;
    })
    .addCase(loadGameProgress.fulfilled, (state, { payload, meta }) => {
      if (state.progressRequestId !== meta.requestId) return;
      state.progressRequestId = null;
      state.progress = payload;
    })
    .addCase(loadGameProgress.rejected, (state, { payload, meta }) => {
      if (state.progressRequestId !== meta.requestId) return;
      state.progressRequestId = null;
      state.progressError = payload ?? 'load';
    }),
});

export default scoredDailyGameSlice.reducer;

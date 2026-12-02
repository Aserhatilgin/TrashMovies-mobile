import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { clearAuth, setAuth } from './authSlice.ts';
import { istanbulDate } from '../utils/istanbulDate.ts';
import type { DailyGameAttempt } from '../features/daily-game/model.ts';
import type { DailyGameQuestionPackage } from '../features/daily-game/questionPackage.ts';
import type { DailyGameRepository } from '../features/daily-game/repository.ts';

export interface DailyGameState {
  userId: string | null;
  sessionGeneration: number;
  day: string | null;
  questionPackage: DailyGameQuestionPackage | null;
  attempt: DailyGameAttempt | null;
  hasLoaded: boolean;
  requestId: string | null;
  hasError: boolean;
}
export interface DailyGameServices {
  dailyGame: DailyGameRepository;
  fetchDailyGamePackage: (day: string, signal?: AbortSignal) => Promise<DailyGameQuestionPackage | null>;
}
interface GameThunkState {
  auth: { user: { id: string } | null; sessionGeneration: number };
  dailyGame: DailyGameState;
}
type Operation = { operation: 'load' } | { operation: 'start' | 'expire'; quizId: string }
  | { operation: 'answer'; quizId: string; question: number; option: number };
type GameRequest = { userId: string; sessionGeneration: number; day: string } & Operation;
type LoadedGame = Pick<DailyGameState, 'questionPackage' | 'attempt'>;
const empty = (userId: string | null = null, sessionGeneration = 0): DailyGameState => ({
  userId, sessionGeneration, day: null, questionPackage: null, attempt: null, hasLoaded: false, requestId: null, hasError: false,
});

export const runDailyGame = createAsyncThunk<LoadedGame, GameRequest,
  { state: GameThunkState; extra: DailyGameServices }>(
  'dailyGame/run',
  async (request, { extra, getState, requestId, signal }) => {
    const repository = extra.dailyGame;
    const { userId, day } = request;
    const questionPackage = request.operation === 'load'
      ? await extra.fetchDailyGamePackage(day, signal) : getState().dailyGame.questionPackage;
    const assertCurrent = () => {
      const state = getState();
      if (state.auth.user?.id !== userId || state.auth.sessionGeneration !== request.sessionGeneration
        || state.dailyGame.requestId !== requestId || istanbulDate(new Date(repository.now())) !== day) {
        throw new Error('Obsolete daily game session.');
      }
    };
    assertCurrent();
    if (questionPackage === null) return { questionPackage, attempt: null };
    const quizId = questionPackage.game.id;
    const attempt = await (request.operation === 'start' ? repository.start(userId, day, quizId)
      : request.operation === 'answer' ? repository.answer(userId, day, request.question, request.option, quizId)
        : repository.load(userId, day, quizId));
    assertCurrent();
    return { questionPackage, attempt };
  },
  { condition: (request, { getState, extra }) => {
    const { auth, dailyGame: state } = getState();
    if (auth.user?.id !== request.userId || auth.sessionGeneration !== request.sessionGeneration
      || state.userId !== request.userId || state.sessionGeneration !== request.sessionGeneration || state.requestId !== null
      || istanbulDate(new Date(extra.dailyGame.now())) !== request.day) return false;
    if (request.operation === 'load') return true;
    if (state.day !== request.day || !state.hasLoaded || state.hasError || state.questionPackage?.game.id !== request.quizId) return false;
    if (request.operation === 'start') return state.attempt === null;
    if (!state.attempt || state.attempt.completedAt !== null) return false;
    return request.operation === 'expire'
      ? extra.dailyGame.now() >= state.attempt.deadlineAt
      : request.operation === 'answer' && request.question === state.attempt.answers.length;
  } },
);

const dailyGameSlice = createSlice({
  name: 'dailyGame', initialState: empty(), reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(setAuth, (state, action) => state.userId === action.payload.id ? state : empty(action.payload.id, state.sessionGeneration + 1))
      .addCase(clearAuth, (state) => empty(null, state.sessionGeneration + 1))
      .addCase(runDailyGame.pending, (state, action) => {
        if (state.day !== action.meta.arg.day) {
          state.questionPackage = null;
          state.attempt = null;
          state.hasLoaded = false;
        }
        state.day = action.meta.arg.day;
        state.requestId = action.meta.requestId;
        state.hasError = false;
      })
      .addCase(runDailyGame.fulfilled, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.questionPackage = action.payload.questionPackage;
        state.attempt = action.payload.attempt;
        state.hasLoaded = true;
        state.requestId = null;
      })
      .addCase(runDailyGame.rejected, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.requestId = null;
        state.hasError = true;
      });
  },
});
export default dailyGameSlice.reducer;

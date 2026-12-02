import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { clearAuth, setAuth } from './authSlice.ts';
import { istanbulDate } from '../utils/istanbulDate.ts';
import type { DailyGameQuestionPackage } from '../features/daily-game/questionPackage.ts';
import type { DailyGameRepository, DailyGameRound } from '../features/daily-game/repository.ts';

export interface DailyGameState {
  userId: string | null;
  sessionGeneration: number;
  day: string | null;
  questionPackage: DailyGameQuestionPackage | null;
  hasLoaded: boolean;
  requestId: string | null;
  hasError: boolean;
  round: DailyGameRound | null;
  hasRestored: boolean;
  roundRequestId: string | null;
  roundError: boolean;
}
export interface DailyGameServices {
  dailyGame: DailyGameRepository;
  fetchDailyGamePackage: (day: string, signal?: AbortSignal) => Promise<DailyGameQuestionPackage | null>;
}
interface GameThunkState {
  auth: { user: { id: string } | null; sessionGeneration: number };
  dailyGame: DailyGameState;
}
type GameSession = { userId: string; sessionGeneration: number };
type PackageRequest = GameSession & { day: string };
type RoundIdentity = { day: string; quizId: string };
type RoundRequest = GameSession & ({ operation: 'restore' } | (RoundIdentity & (
  { operation: 'start'; startedAt: number } | { operation: 'expire' } | { operation: 'answer'; question: number; option: number }
)));
type GameThunkConfig = { state: GameThunkState; extra: DailyGameServices };

const empty = (userId: string | null = null, sessionGeneration = 0): DailyGameState => ({
  userId, sessionGeneration, day: null, questionPackage: null, hasLoaded: false, requestId: null, hasError: false,
  round: null, hasRestored: false, roundRequestId: null, roundError: false,
});

function ownsSession({ auth, dailyGame }: GameThunkState, { userId, sessionGeneration }: GameSession): boolean {
  return auth.user?.id === userId && auth.sessionGeneration === sessionGeneration
    && dailyGame.userId === userId && dailyGame.sessionGeneration === sessionGeneration;
}

export function dailyGameView(state: GameThunkState, today: string, keepResult: boolean) {
  const userId = state.auth.user?.id;
  if (!userId || !ownsSession(state, { userId, sessionGeneration: state.auth.sessionGeneration })) {
    return { questionPackage: null, attempt: null, hasError: false, busy: true };
  }
  const { dailyGame } = state;
  const saved = dailyGame.round;
  const round = saved && (keepResult || saved.attempt.day === today || saved.attempt.completedAt === null) ? saved : null;
  const isToday = dailyGame.day === today;
  return {
    questionPackage: round?.questionPackage ?? (isToday ? dailyGame.questionPackage : null),
    attempt: round?.attempt ?? null,
    hasError: dailyGame.roundError || (!round && isToday && dailyGame.hasError),
    busy: dailyGame.roundRequestId !== null || (!dailyGame.hasRestored && !dailyGame.roundError)
      || (!round && (!isToday || dailyGame.requestId !== null || (!dailyGame.hasLoaded && !dailyGame.hasError))),
  };
}

export const loadDailyGamePackage = createAsyncThunk<{
  questionPackage: DailyGameQuestionPackage | null;
  recoveredRound: DailyGameRound | null;
}, PackageRequest, GameThunkConfig>(
  'dailyGame/loadPackage',
  async (request, { extra, getState, requestId, signal }) => {
    const { userId, day } = request;
    const questionPackage = await extra.fetchDailyGamePackage(day, signal);
    const assertCurrent = () => {
      const state = getState();
      if (!ownsSession(state, request) || state.dailyGame.requestId !== requestId
        || istanbulDate(new Date(extra.dailyGame.now())) !== day) throw new Error('Obsolete daily game package request.');
    };
    assertCurrent();
    const { round } = getState().dailyGame;
    const recoveredRound = questionPackage && round?.attempt.day !== day && round?.attempt.completedAt !== null
      ? await extra.dailyGame.restoreRound(userId, questionPackage) : null;
    assertCurrent();
    return { questionPackage, recoveredRound };
  },
  { condition: (request, { getState, extra }) => {
    const state = getState();
    return ownsSession(state, request) && istanbulDate(new Date(extra.dailyGame.now())) === request.day
      && (state.dailyGame.requestId === null || state.dailyGame.day !== request.day);
  } },
);

export const runDailyGame = createAsyncThunk<DailyGameRound | null, RoundRequest, GameThunkConfig>(
  'dailyGame/run',
  async (request, { extra, getState, requestId }) => {
    const repository = extra.dailyGame;
    const { userId } = request;
    const { round, questionPackage } = getState().dailyGame;
    let saved: DailyGameRound | null;
    if (request.operation === 'restore') {
      saved = await repository.restoreRound(userId, questionPackage ?? undefined);
    } else if (request.operation === 'start') {
      saved = questionPackage && await repository.startRound(userId, questionPackage, request.startedAt);
    } else {
      const { day, quizId } = request;
      const attempt = await (request.operation === 'answer'
        ? repository.answer(userId, day, request.question, request.option, quizId) : repository.load(userId, day, quizId));
      saved = round && attempt ? { questionPackage: round.questionPackage, attempt } : null;
    }
    const state = getState();
    if (!ownsSession(state, request) || state.dailyGame.roundRequestId !== requestId) {
      throw new Error('Obsolete daily game session.');
    }
    return saved;
  },
  { condition: (request, { getState, extra }) => {
    const state = getState();
    const { dailyGame } = state;
    if (!ownsSession(state, request) || dailyGame.roundRequestId !== null) return false;
    if (request.operation === 'restore') return true;
    if (!dailyGame.hasRestored || dailyGame.roundError) return false;
    const { day, quizId } = request;
    const attempt = dailyGame.round?.attempt;
    if (request.operation === 'start') {
      return dailyGame.questionPackage?.game.id === quizId && dailyGame.day === day && !dailyGame.hasError
        && istanbulDate(new Date(request.startedAt)) === day
        && attempt?.completedAt !== null && attempt?.day !== day;
    }
    if (attempt?.day !== day || attempt.quizId !== quizId || attempt.completedAt !== null) return false;
    return request.operation === 'expire'
      ? extra.dailyGame.now() >= attempt.deadlineAt
      : request.operation === 'answer' && request.question === attempt.answers.length;
  } },
);

const dailyGameSlice = createSlice({
  name: 'dailyGame', initialState: empty(), reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(setAuth, (state, action) => state.userId === action.payload.id ? state : empty(action.payload.id, state.sessionGeneration + 1))
      .addCase(clearAuth, (state) => empty(null, state.sessionGeneration + 1))
      .addCase(loadDailyGamePackage.pending, (state, action) => {
        if (state.day !== action.meta.arg.day) {
          state.questionPackage = null;
          state.hasLoaded = false;
        }
        state.day = action.meta.arg.day;
        state.requestId = action.meta.requestId;
        state.hasError = false;
      })
      .addCase(loadDailyGamePackage.fulfilled, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.questionPackage = action.payload.questionPackage;
        state.hasLoaded = true;
        state.requestId = null;
        const recovered = action.payload.recoveredRound;
        if (recovered?.attempt.day === state.day && state.roundRequestId === null
          && state.round?.attempt.completedAt !== null && state.round?.attempt.day !== state.day) {
          state.round = recovered;
        }
      })
      .addCase(loadDailyGamePackage.rejected, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.requestId = null;
        state.hasError = true;
      })
      .addCase(runDailyGame.pending, (state, action) => {
        state.roundRequestId = action.meta.requestId;
        state.roundError = false;
      })
      .addCase(runDailyGame.fulfilled, (state, action) => {
        if (state.roundRequestId !== action.meta.requestId) return;
        state.round = action.payload;
        state.hasRestored = true;
        state.roundRequestId = null;
      })
      .addCase(runDailyGame.rejected, (state, action) => {
        if (state.roundRequestId !== action.meta.requestId) return;
        state.roundRequestId = null;
        state.roundError = true;
      });
  },
});
export default dailyGameSlice.reducer;

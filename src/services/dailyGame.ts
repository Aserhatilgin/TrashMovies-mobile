import {
  answerRequestId, classifyGameRpcFailure, GameRequestError, parseGameProgress, parseScoredGame,
} from '../features/daily-game/scoredGame';
import { supabase } from '../lib/supabase';
import { historyPageSize, parseGameHistory, parseGameResult, type HistoryCursor } from '../features/daily-game/gameHistory';

const REQUEST_TIMEOUT_MS = 10000;
async function gameRpc(
  name: string, args: Record<string, string | number>, signal: AbortSignal, readOnly = false,
): Promise<unknown> {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  const timeout = setTimeout(stop, REQUEST_TIMEOUT_MS);
  try {
    const { data, error, status } = await supabase.rpc(name, args, { get: readOnly }).abortSignal(controller.signal);
    if (error) throw new GameRequestError(classifyGameRpcFailure({ status, code: error.code }, readOnly ? 'load' : 'save'));
    return data;
  } catch (error) {
    if (controller.signal.aborted || error instanceof TypeError) throw new GameRequestError('network');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', stop);
  }
}

export const gameHistoryService = {
  async page(userId: string, cursor: HistoryCursor | null, signal: AbortSignal) {
    return parseGameHistory(await gameRpc('get_my_game_history', {
      p_expected_user_id: userId, p_limit: historyPageSize,
      ...(cursor && { p_before_at: cursor.awardedAt, p_before_attempt_id: cursor.attemptId }),
    }, signal, true));
  },
  async result(userId: string, attemptId: string, signal: AbortSignal) {
    return parseGameResult(await gameRpc('get_my_game_result', {
      p_expected_user_id: userId, p_attempt_id: attemptId,
    }, signal, true), attemptId);
  },
};

export const scoredGameService = {
  async state(userId: string, attemptId: string | null, signal: AbortSignal) {
    return parseScoredGame(await gameRpc('get_daily_game_state', {
      p_expected_user_id: userId, ...(attemptId !== null ? { p_attempt_id: attemptId } : {}),
    }, signal, true));
  },
  async start(userId: string, day: string, signal: AbortSignal) {
    return parseScoredGame(await gameRpc('start_daily_game', {
      p_expected_day: day, p_expected_user_id: userId,
    }, signal));
  },
  async answer(attemptId: string, questionId: string, position: number, option: number, signal: AbortSignal) {
    return parseScoredGame(await gameRpc('submit_daily_game_answer', {
      p_attempt_id: attemptId, p_question_id: questionId, p_option_index: option,
      p_request_id: answerRequestId(position, option),
    }, signal));
  },
  async sync(userId: string, attemptId: string, signal: AbortSignal) {
    return parseScoredGame(await gameRpc('sync_daily_game_attempt', {
      p_attempt_id: attemptId, p_expected_user_id: userId,
    }, signal));
  },
  async progress(userId: string, signal: AbortSignal) {
    return parseGameProgress(await gameRpc('get_my_game_progress', {
      p_expected_user_id: userId, p_limit: 1,
    }, signal, true));
  },
};

import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useDispatch, useSelector } from 'react-redux';
import { estimatedServerTime, isGameAttempt } from '../features/daily-game/scoredGame';
import { store, type AppDispatch, type RootState } from '../store';
import { ownsScoredSession, requestScoredGame } from '../store/scoredDailyGameSlice';
import { istanbulDate } from '../utils/istanbulDate';

export function useDailyGame(attemptId: string | null = null) {
  const dispatch = useDispatch<AppDispatch>();
  const userId = useSelector((state: RootState) => state.auth.user?.id);
  const sessionGeneration = useSelector((state: RootState) => state.auth.sessionGeneration);
  const game = useSelector((state: RootState) => state.scoredDailyGame);
  const [now, setNow] = useState(() => performance.now());
  const refreshQueued = useRef(false);
  const expiryRequestedFor = useRef<string | null>(null);

  const reload = useCallback(() => {
    const clock = performance.now();
    setNow(clock);
    if (!userId) return;
    const session = { userId, sessionGeneration, viewAttemptId: attemptId };
    const state = store.getState();
    if (!ownsScoredSession(state, session)) return;
    const { pendingAnswer, snapshot, observedAt, requestId } = state.scoredDailyGame;
    if (requestId !== null) {
      refreshQueued.current = true;
      return;
    }
    refreshQueued.current = false;
    if (pendingAnswer && (!attemptId || pendingAnswer.attemptId === attemptId)) {
      void dispatch(requestScoredGame({ ...session, kind: 'answer', ...pendingAnswer }));
    } else if (isGameAttempt(snapshot) && (!attemptId || snapshot.attemptId === attemptId)
      && (snapshot.status === 'expired_pending' || (snapshot.status === 'active'
        && estimatedServerTime({ serverNow: snapshot.serverNow, observedAt }, clock) >= snapshot.deadlineAt))) {
      void dispatch(requestScoredGame({ ...session, kind: 'sync', attemptId: snapshot.attemptId }));
    } else {
      void dispatch(requestScoredGame({ ...session, kind: 'load', attemptId }));
    }
  }, [attemptId, dispatch, sessionGeneration, userId]);

  useFocusEffect(useCallback(() => {
    expiryRequestedFor.current = null;
    reload();
    const tick = setInterval(() => {
      const currentTime = performance.now();
      if (!userId) return;
      const state = store.getState();
      const session = { userId, sessionGeneration, viewAttemptId: attemptId };
      if (!ownsScoredSession(state, session)) return;
      const { snapshot, observedAt, error, requestId } = state.scoredDailyGame;
      if (snapshot?.status === 'active') setNow(currentTime);
      if (refreshQueued.current && requestId === null) {
        reload();
        return;
      }
      if (!snapshot || requestId !== null) return;
      const serverTime = estimatedServerTime({ serverNow: snapshot.serverNow, observedAt }, currentTime);
      const shownDay = snapshot.status === 'completed' ? snapshot.playDay : 'today' in snapshot ? snapshot.today : null;
      if (isGameAttempt(snapshot) && (!attemptId || snapshot.attemptId === attemptId)
        && (snapshot.status === 'expired_pending' || (snapshot.status === 'active' && serverTime >= snapshot.deadlineAt))) {
        if (expiryRequestedFor.current !== snapshot.attemptId) {
          expiryRequestedFor.current = snapshot.attemptId;
          reload();
        }
        return;
      }
      if (snapshot.status === 'active' && !error) expiryRequestedFor.current = null;
      if (!error && (snapshot.status === 'day_changed' || (!attemptId && shownDay
        && snapshot.status !== 'active' && shownDay !== istanbulDate(new Date(serverTime))))) {
        void dispatch(requestScoredGame({ ...session, kind: 'load', attemptId }));
      }
    }, 250);
    const listener = AppState.addEventListener('change', next => { if (next === 'active') reload(); });
    return () => { refreshQueued.current = false; clearInterval(tick); listener.remove(); };
  }, [attemptId, dispatch, reload, sessionGeneration, userId]));

  const current = game.userId === userId && game.sessionGeneration === sessionGeneration;
  const viewMatches = game.viewAttemptId === attemptId;
  const roundMatches = attemptId !== null && isGameAttempt(game.snapshot) && game.snapshot.attemptId === attemptId;
  const snapshot = current && (viewMatches || roundMatches) ? game.snapshot : null;
  const activeRound = snapshot?.status === 'active' ? snapshot : null;
  const seconds = activeRound ? Math.max(0, Math.ceil((activeRound.deadlineAt
    - estimatedServerTime({ serverNow: activeRound.serverNow, observedAt: game.observedAt }, now)) / 1000)) : 0;
  const open = async (): Promise<string | null> => {
    if (!userId) return null;
    const session = { userId, sessionGeneration, viewAttemptId: attemptId };
    const state = store.getState();
    if (!ownsScoredSession(state, session) || state.scoredDailyGame.requestId || state.scoredDailyGame.error) return null;
    const { snapshot: value } = state.scoredDailyGame;
    if (isGameAttempt(value)) return value.attemptId;
    if (value?.status !== 'ready') return null;
    const result = await dispatch(requestScoredGame({ ...session, kind: 'start', day: value.today }));
    if (!ownsScoredSession(store.getState(), session) || !requestScoredGame.fulfilled.match(result)) return null;
    return isGameAttempt(result.payload.snapshot) ? result.payload.snapshot.attemptId : null;
  };
  const answer = (questionId: string, position: number, option: number) => {
    if (!userId || !activeRound) return;
    void dispatch(requestScoredGame({
      userId, sessionGeneration, kind: 'answer', attemptId: activeRound.attemptId, questionId, position, option,
      viewAttemptId: attemptId,
    }));
  };
  return {
    snapshot, seconds, open, answer, reload, error: current ? game.error : null,
    busy: !current || game.requestId !== null || (!snapshot && !game.error),
    answerLocked: now < game.answerLockedUntil || game.pendingAnswer !== null,
  };
}

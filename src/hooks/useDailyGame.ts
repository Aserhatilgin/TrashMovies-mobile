import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useDispatch, useSelector } from 'react-redux';
import { store, type AppDispatch, type RootState } from '../store';
import { dailyGameView, loadDailyGamePackage, runDailyGame } from '../store/dailyGameSlice';
import { istanbulDate } from '../utils/istanbulDate';

export function useDailyGame(keepResult = false) {
  const dispatch = useDispatch<AppDispatch>();
  const auth = useSelector((state: RootState) => state.auth);
  const dailyGame = useSelector((state: RootState) => state.dailyGame);
  const { user, sessionGeneration } = auth;
  const userId = user?.id ?? null;
  const [now, setNow] = useState(Date.now);
  const day = istanbulDate(new Date(now));

  const sync = useCallback((refresh: boolean) => {
    const time = Date.now();
    setNow(time);
    if (!userId) return;
    const currentDay = istanbulDate(new Date(time));
    const current = store.getState().dailyGame;
    const session = { userId, sessionGeneration };
    const shouldRestore = current.roundError ? refresh : !current.hasRestored;
    if (current.roundRequestId === null && shouldRestore) {
      void dispatch(runDailyGame({ ...session, operation: 'restore' }));
    } else if (current.roundRequestId === null && !current.roundError
      && current.round?.attempt.completedAt === null && time >= current.round.attempt.deadlineAt) {
      const { day, quizId } = current.round.attempt;
      void dispatch(runDailyGame({ ...session, day, quizId, operation: 'expire' }));
    }
    if (refresh || current.day !== currentDay || (!current.hasLoaded && !current.hasError)) {
      void dispatch(loadDailyGamePackage({ ...session, day: currentDay }));
    }
  }, [dispatch, userId, sessionGeneration]);

  const reload = useCallback(() => { sync(true); }, [sync]);
  useFocusEffect(useCallback(() => {
    reload();
    const timer = setInterval(() => sync(false), 250);
    const subscription = AppState.addEventListener('change', (next) => { if (next === 'active') reload(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [reload, sync]));

  const view = dailyGameView({ auth, dailyGame }, day, keepResult);
  const { attempt, questionPackage } = view;
  const start = () => userId && questionPackage && !attempt
    ? dispatch(runDailyGame({ userId, sessionGeneration, day, quizId: questionPackage.game.id,
      operation: 'start', startedAt: Date.now() })) : null;
  const answer = (option: number) => {
    if (userId && attempt && attempt.completedAt === null) {
      void dispatch(runDailyGame({ userId, sessionGeneration, day: attempt.day, quizId: attempt.quizId,
        operation: 'answer', question: attempt.answers.length, option }));
    }
  };
  return { ...view, now, start, answer, reload };
}

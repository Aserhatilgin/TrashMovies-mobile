import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useDispatch, useSelector } from 'react-redux';
import { store, type AppDispatch, type RootState } from '../store';
import { runDailyGame } from '../store/dailyGameSlice';
import { finishExpiredAttempt } from '../features/daily-game/model';
import { istanbulDate } from '../utils/istanbulDate';

export function useDailyGame() {
  const dispatch = useDispatch<AppDispatch>();
  const { user, sessionGeneration } = useSelector((state: RootState) => state.auth);
  const state = useSelector((state: RootState) => state.dailyGame);
  const userId = user?.id ?? null;
  const [now, setNow] = useState(Date.now);
  const day = istanbulDate(new Date(now));
  const reload = useCallback(() => {
    const time = Date.now();
    setNow(time);
    return userId ? dispatch(runDailyGame({ userId, sessionGeneration, day: istanbulDate(new Date(time)), operation: 'load' })) : null;
  }, [dispatch, userId, sessionGeneration]);

  useFocusEffect(useCallback(() => {
    reload();
    const tick = () => {
      const time = Date.now();
      setNow(time);
      if (!userId) return;
      const currentDay = istanbulDate(new Date(time));
      const current = store.getState().dailyGame;
      if (current.requestId !== null) return;
      if (current.day !== currentDay || (!current.hasLoaded && !current.hasError)) {
        void dispatch(runDailyGame({ userId, sessionGeneration, day: currentDay, operation: 'load' }));
      } else if (!current.hasError && current.attempt?.completedAt === null && time >= current.attempt.deadlineAt) {
        void dispatch(runDailyGame({ userId, sessionGeneration, day: currentDay, quizId: current.attempt.quizId, operation: 'expire' }));
      }
    };
    const timer = setInterval(tick, 250);
    const subscription = AppState.addEventListener('change', (next) => { if (next === 'active') reload(); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, [dispatch, reload, userId, sessionGeneration]));

  const owned = state.userId === userId && state.sessionGeneration === sessionGeneration && state.day === day;
  const questionPackage = owned ? state.questionPackage : null;
  const attempt = owned && state.attempt
    ? state.requestId !== null ? state.attempt : finishExpiredAttempt(state.attempt, now) : null;
  const start = () => userId && questionPackage
    ? dispatch(runDailyGame({ userId, sessionGeneration, day, quizId: questionPackage.game.id, operation: 'start' })) : null;
  const answer = (option: number) => {
    if (userId && attempt && attempt.completedAt === null) {
      void dispatch(runDailyGame({ userId, sessionGeneration, day, quizId: attempt.quizId, operation: 'answer', question: attempt.answers.length, option }));
    }
  };
  return { questionPackage, attempt, now, start, answer, reload,
    hasError: owned && state.hasError,
    busy: !owned || state.requestId !== null || (!state.hasLoaded && !state.hasError),
  };
}

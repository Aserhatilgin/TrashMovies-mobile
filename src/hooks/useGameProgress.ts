import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch, RootState } from '../store';
import { loadGameProgress } from '../store/scoredDailyGameSlice';

export function useGameProgress() {
  const dispatch = useDispatch<AppDispatch>();
  const userId = useSelector((state: RootState) => state.auth.user?.id);
  const sessionGeneration = useSelector((state: RootState) => state.auth.sessionGeneration);
  const { progress, progressError, progressRequestId } = useSelector((state: RootState) => state.scoredDailyGame);
  const reload = useCallback(() => {
    if (userId) void dispatch(loadGameProgress({ userId, sessionGeneration }));
  }, [dispatch, sessionGeneration, userId]);
  useFocusEffect(useCallback(() => {
    reload();
    const listener = AppState.addEventListener('change', next => { if (next === 'active') reload(); });
    return () => listener.remove();
  }, [reload]));
  return { progress, error: progressError, busy: progressRequestId !== null, reload };
}

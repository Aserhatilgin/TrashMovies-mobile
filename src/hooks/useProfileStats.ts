import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { useDispatch, useSelector } from 'react-redux';

import type { AppDispatch, RootState } from '../store';
import { loadProfileStats } from '../store/profileStatsSlice';

export function useProfileStats() {
  const dispatch = useDispatch<AppDispatch>();
  const { userId, stats, hasError } = useSelector((state: RootState) => state.profileStats);
  const reload = useCallback(() => {
    if (userId) void dispatch(loadProfileStats(userId));
  }, [dispatch, userId]);

  useFocusEffect(useCallback(() => {
    reload();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') reload();
    });
    return () => listener.remove();
  }, [reload]));

  return { stats, hasError, loading: !hasError && !stats, reload };
}

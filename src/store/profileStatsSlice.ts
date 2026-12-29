import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { ProfileStats } from '../features/profile/profileStats';
import type { fetchProfileStats } from '../services/profile';
import { clearAuth, setAuth } from './authSlice.ts';

interface ProfileStatsState {
  userId: string | null;
  stats: ProfileStats | null;
  requestId: string | null;
  hasError: boolean;
}

const initialState: ProfileStatsState = { userId: null, stats: null, requestId: null, hasError: false };

export const loadProfileStats = createAsyncThunk<ProfileStats, string, {
  state: { profileStats: ProfileStatsState };
  extra: { fetchProfileStats: typeof fetchProfileStats };
}>(
  'profileStats/load',
  (userId, { extra, signal }) => extra.fetchProfileStats(userId, signal),
  { condition: (userId, { getState }) => getState().profileStats.userId === userId },
);

const profileStatsSlice = createSlice({
  name: 'profileStats',
  initialState,
  reducers: {},
  extraReducers: builder => {
    builder
      .addCase(setAuth, (state, action) => {
        if (state.userId !== action.payload.id) return { ...initialState, userId: action.payload.id };
      })
      .addCase(clearAuth, () => initialState)
      .addCase(loadProfileStats.pending, (state, action) => {
        state.requestId = action.meta.requestId;
        state.hasError = false;
      })
      .addCase(loadProfileStats.fulfilled, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.stats = action.payload;
        state.requestId = null;
      })
      .addCase(loadProfileStats.rejected, (state, action) => {
        if (state.requestId !== action.meta.requestId) return;
        state.requestId = null;
        state.stats = null;
        state.hasError = !action.meta.aborted;
      });
  },
});

export default profileStatsSlice.reducer;

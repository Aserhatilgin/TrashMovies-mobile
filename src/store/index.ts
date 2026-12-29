import { configureStore } from '@reduxjs/toolkit';
import authReducer from './authSlice';
import activityReducer from './activitySlice';
import userDomainReducer from './userDomainSlice';
import movieTasteReducer from './movieTasteSlice';
import { fetchMovieTaste, saveMovieTaste } from '../services/movieTaste';
import { initializeUserDomain } from '../services/userDomain';
import dailyMoviesReducer from './dailyMoviesSlice';
import { fetchDailyMovieFeed } from '../services/movies';
import sharedDailyMoviesReducer from './sharedDailyMoviesSlice';
import { fetchSharedDailyMovieFeed } from '../services/sharedDailyMovies';
import weeklyMoviesReducer from './weeklyMoviesSlice';
import { fetchWeeklyMovieCollection } from '../services/weeklyMovies';
import scoredDailyGameReducer from './scoredDailyGameSlice';
import { scoredGameService } from '../services/dailyGame';
import profileStatsReducer from './profileStatsSlice';
import { fetchProfileStats } from '../services/profile';

export const store = configureStore({
  reducer: {
    auth: authReducer,
    activity: activityReducer,
    userDomain: userDomainReducer,
    movieTaste: movieTasteReducer,
    dailyMovies: dailyMoviesReducer,
    sharedDailyMovies: sharedDailyMoviesReducer,
    weeklyMovies: weeklyMoviesReducer,
    scoredDailyGame: scoredDailyGameReducer,
    profileStats: profileStatsReducer,
    // İleride buraya movies: movieReducer falan da ekleyeceğiz
  },
  middleware: (getDefaultMiddleware) => getDefaultMiddleware({
    thunk: { extraArgument: { initializeUserDomain, fetchMovieTaste, saveMovieTaste, fetchDailyMovieFeed, fetchSharedDailyMovieFeed, fetchWeeklyMovieCollection, scoredGameService, fetchProfileStats } },
  }),
});

// TypeScript için RootState ve AppDispatch tiplerini dışarı aktarıyoruz (Senior Dokunuşu ✨)
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

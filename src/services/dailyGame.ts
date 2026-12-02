import AsyncStorage from '@react-native-async-storage/async-storage';
import { createDailyGameRepository } from '../features/daily-game/repository';
import { parseDailyGamePackage, type DailyGameQuestionPackage } from '../features/daily-game/questionPackage';
import { supabase } from '../lib/supabase';

export const dailyGame = createDailyGameRepository(AsyncStorage);

export async function fetchDailyGamePackage(day: string, signal?: AbortSignal): Promise<DailyGameQuestionPackage | null> {
  const query = supabase.rpc('get_today_daily_game', { p_expected_day: day }, { get: true });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error('Unable to load the daily game package.');
  return data === null ? null : parseDailyGamePackage(data, day);
}

import { parseProfileStats, type ProfileStats } from '../features/profile/profileStats';
import { supabase } from '../lib/supabase';

export async function fetchProfileStats(userId: string, signal: AbortSignal): Promise<ProfileStats> {
  const { data, error } = await supabase.rpc('get_my_profile_stats', {
    p_expected_user_id: userId,
  }, { get: true }).abortSignal(signal);
  if (error) throw error;
  return parseProfileStats(data);
}

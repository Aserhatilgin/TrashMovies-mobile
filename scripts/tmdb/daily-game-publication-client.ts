import { createClient } from '@supabase/supabase-js';
import { validateSupabaseProject, validateSupabaseServiceRoleKey } from './config.ts';

export function dailyGamePublicationClient(target: '--local' | '--remote') {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const projectRef = process.env.SUPABASE_EXPECTED_PROJECT_REF?.trim() ?? '';
  if (!url || !key) throw new Error('Supabase publication configuration is incomplete.');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('SUPABASE_URL is not a valid URL.');
  }
  if (parsed.pathname !== '/' || parsed.search || parsed.hash || parsed.username || parsed.password) {
    throw new Error('Expected a Supabase API origin.');
  }
  if (target === '--local') {
    if (parsed.protocol !== 'http:' || !['127.0.0.1', '[::1]'].includes(parsed.hostname) || !parsed.port) {
      throw new Error('Local publication requires a loopback HTTP origin with a port.');
    }
  } else {
    validateSupabaseProject(url, projectRef);
    if (parsed.port) throw new Error('Expected the standard HTTPS port for hosted Supabase.');
  }
  validateSupabaseServiceRoleKey(key);
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return { supabase, projectRef };
}

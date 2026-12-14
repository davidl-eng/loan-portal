import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL } from '@/lib/config';

// Full-access client for sending invitations. The key lives only in Vercel's environment
// settings (SUPABASE_SECRET_KEY) and never reaches the browser. Use only after checking
// the caller is the owner.
export function supabaseAdmin() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

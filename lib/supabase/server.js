import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { SUPABASE_URL, SUPABASE_KEY } from '@/lib/config';

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => { try { list.forEach(({ name, value, options }) => store.set(name, value, options)); } catch { /* read-only in server components */ } },
    },
  });
}

// The signed-in user, their profile and whether this session passed two-factor.
export async function whoami() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { sb, user: null, profile: null, aal: null };
  const [{ data: profile }, { data: aal }] = await Promise.all([
    sb.from('profiles').select('id,email,full_name,role,account_id,syndicator_id,broker_id,scope_brands,scope_products').eq('id', user.id).single(),
    sb.auth.mfa.getAuthenticatorAssuranceLevel(),
  ]);
  return { sb, user, profile, aal };
}

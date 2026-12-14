import { redirect } from 'next/navigation';
import { whoami } from '@/lib/supabase/server';
import { STAFF } from '@/lib/config';

// Staff only, and only after two-factor. The database enforces the same rule on every query.
export async function staffOnly() {
  const w = await whoami();
  if (!w.user) redirect('/login');
  if (!STAFF.includes(w.profile?.role)) redirect('/');
  if (w.aal?.currentLevel !== 'aal2') redirect('/mfa');
  return w;
}

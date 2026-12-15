import { redirect } from 'next/navigation';
import { whoami } from '@/lib/supabase/server';
import { STAFF } from '@/lib/config';

// Sends each person to the right place for their role.
export default async function Home() {
  const { user, profile, aal } = await whoami();
  if (!user) redirect('/login');
  const role = profile?.role;
  if (STAFF.includes(role)) redirect(aal?.currentLevel === 'aal2' ? '/admin' : '/mfa');
  if (role === 'customer' && profile.account_id) redirect('/portal');
  if (role === 'syndicator' && profile.syndicator_id) redirect('/syndicator');
  if (role === 'broker' && profile.broker_id) redirect('/broker');
  redirect('/no-access');
}

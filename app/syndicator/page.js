import { redirect } from 'next/navigation';
import Header from '@/app/header';
import { whoami } from '@/lib/supabase/server';
import { loadPartner, SyndicatorView } from '@/app/partner-views';

export const dynamic = 'force-dynamic';
export default async function SyndicatorPortal() {
  const { sb, user, profile } = await whoami();
  if (!user) redirect('/login');
  if (profile?.role !== 'syndicator' || !profile.syndicator_id) redirect('/');
  const data = await loadPartner(sb, 'syndicator', profile.syndicator_id);
  return (<><Header who={user.email} /><main><SyndicatorView data={data} /></main></>);
}

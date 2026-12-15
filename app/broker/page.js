import { redirect } from 'next/navigation';
import Header from '@/app/header';
import { whoami } from '@/lib/supabase/server';
import { loadPartner, BrokerView } from '@/app/partner-views';

export const dynamic = 'force-dynamic';
export default async function BrokerPortal() {
  const { sb, user, profile } = await whoami();
  if (!user) redirect('/login');
  if (profile?.role !== 'broker' || !profile.broker_id) redirect('/');
  const data = await loadPartner(sb, 'broker', profile.broker_id);
  return (<><Header who={user.email} /><main><BrokerView data={data} broker={data.brokers.find((b) => b.id === profile.broker_id)} /></main></>);
}

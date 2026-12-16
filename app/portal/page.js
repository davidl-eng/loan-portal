import { redirect } from 'next/navigation';
import Header from '@/app/header';
import { whoami } from '@/lib/supabase/server';
import { loadOne } from '@/lib/data';
import CustomerView from '@/app/customer-view';
import { requestDraw, requestPaydown, requestPayment, acceptOffer } from './actions';

export const dynamic = 'force-dynamic';

export default async function Portal({ searchParams }) {
  const q = await searchParams;
  const { sb, user, profile } = await whoami();
  if (!user) redirect('/login');
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const r = await loadOne(sb, profile.account_id);
  if (!r) redirect('/no-access');
  const { data: ps } = await sb.from('portal_settings').select('pay_instructions').eq('id', 1).maybeSingle();
  return (<>
    <Header who={user.email} />
    <main><CustomerView a={r.a} c={r.c} requests={r.requests} offers={r.offers} q={q} actions={{ requestDraw, requestPaydown, requestPayment, acceptOffer }} instructions={ps?.pay_instructions || ''} /></main>
  </>);
}

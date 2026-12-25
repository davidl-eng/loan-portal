import { redirect } from 'next/navigation';
import Header from '@/app/header';
import { whoami } from '@/lib/supabase/server';
import { loadOne } from '@/lib/data';
import CustomerView from '@/app/customer-view';
import { requestDraw, requestPaydown, requestPayment, acceptOffer, signContract, confirmDraw, respondRenewal } from './actions';
import { drawConfirmation } from '@/lib/drawconfirm.mjs';
import { todayNY } from '@/lib/fmt';
import SignCard from '@/app/sign-card';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { merchantDocs } from '@/lib/merchant-docs';

export const dynamic = 'force-dynamic';

export default async function Portal({ searchParams }) {
  const q = await searchParams;
  const { sb, user, profile } = await whoami();
  if (!user) redirect('/login');
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const r = await loadOne(sb, profile.account_id);
  if (!r) redirect('/no-access');
  const { data: ps } = await sb.from('portal_settings').select('pay_instructions').eq('id', 1).maybeSingle();
  // contracts sent to this deal (the database shows a client only those); file links made server-side
  const { data: cs } = await sb.from('contracts').select('id,title,status,signers,signatures,sent_at,signed_at,file_path,signed_path,docusign_envelope_id').eq('account_id', profile.account_id).in('status', ['sent', 'partly_signed', 'signed']).order('created_at', { ascending: false });
  const admin = cs?.length ? supabaseAdmin() : null;
  const paths = (cs || []).map((c) => (c.status === 'signed' ? c.signed_path : c.file_path)).filter(Boolean);
  const urls = admin && paths.length ? (await admin.storage.from('deal-docs').createSignedUrls(paths, 1800)).data || [] : [];
  const u = Object.fromEntries(urls.map((x) => [x.path, x.signedUrl]));
  const contracts = (cs || []).map((c) => ({ ...c, url: u[c.file_path], signedUrl: u[c.signed_path], file_path: undefined, signed_path: undefined, signatures: (c.signatures || []).map((g) => ({ slot: g.slot, name: g.name })) }));
  const docs = await merchantDocs(supabaseAdmin(), profile.account_id);  // this merchant's deal only
  const toConfirm = r.requests.filter((x) => x.status === 'pending' && x.confirmation?.offer && !x.confirmation?.signed)
    .map((x) => ({ id: x.id, note: x.note, doc: drawConfirmation(r.a, r.c, { amount: Number(x.amount), today: todayNY(), over: x.confirmation.offer.over || {} }) }));
  return (<>
    <Header who={user.email} />
    <main>{contracts.length > 0 && (q?.err ? <div className="err">{q.err}</div> : q?.ok ? <div className="note" style={{ marginTop: 12 }}>{q.ok}</div> : null)}
      <SignCard contracts={contracts} me={String(profile.email || user.email || '').toLowerCase()} action={signContract} />
      <CustomerView a={r.a} c={r.c} requests={r.requests} offers={r.offers} renewals={r.renewals} q={contracts.length ? { ...q, ok: undefined, err: undefined } : q} docs={docs} toConfirm={toConfirm} actions={{ requestDraw, requestPaydown, requestPayment, acceptOffer, confirmDraw, respondRenewal }} instructions={ps?.pay_instructions || ''} /></main>
  </>);
}

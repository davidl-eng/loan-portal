import { ownerOnly } from '../owner';
import { loadOne } from '@/lib/data';
import CustomerView from '@/app/customer-view';
import SignCard from '@/app/sign-card';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { merchantDocs } from '@/lib/merchant-docs';
import { isDemoDeal } from '@/lib/plaidsample.mjs';
import { requestDraw, requestPaydown, requestPayment, acceptOffer, respondRenewal } from '@/app/portal/actions';

export const dynamic = 'force-dynamic';

// Shows exactly what a customer sees for one account. Real deals are read-only; on demo deals the owner can send test requests.
export default async function ViewAsCustomer({ searchParams }) {
  const q = await searchParams;
  const { sb } = await ownerOnly();
  const { data: accounts } = await sb.from('accounts').select('id,deal_id,name').order('deal_id');
  const id = q.id || accounts?.[0]?.id;
  const r = id ? await loadOne(sb, id) : null;
  const docs = id ? await merchantDocs(sb, id) : [];
  const demo = r && isDemoDeal(r.a);
  // contracts the customer sees (sent, partly signed, signed), as on their portal; signing itself needs their login
  const { data: cs } = id ? await sb.from('contracts').select('id,title,status,signers,signatures,sent_at,signed_at,file_path,signed_path,docusign_envelope_id').eq('account_id', id).in('status', ['sent', 'partly_signed', 'signed']).order('created_at', { ascending: false }) : { data: [] };
  const paths = (cs || []).map((c) => (c.status === 'signed' ? c.signed_path : c.file_path)).filter(Boolean);
  const admin = paths.length ? supabaseAdmin() : null;
  const u = Object.fromEntries(((admin && (await admin.storage.from('deal-docs').createSignedUrls(paths, 1800)).data) || []).map((x) => [x.path, x.signedUrl]));
  const contracts = (cs || []).map((c) => ({ ...c, url: u[c.file_path], signedUrl: u[c.signed_path], signatures: (c.signatures || []).map((g) => ({ slot: g.slot, name: g.name })) }));
  const actions = demo ? { requestDraw: requestDraw.bind(null, r.a.id), requestPaydown: requestPaydown.bind(null, r.a.id), requestPayment: requestPayment.bind(null, r.a.id), acceptOffer: acceptOffer.bind(null, r.a.id), respondRenewal: respondRenewal.bind(null, r.a.id) } : null;
  return (<>
    <form className="preview-bar row" method="get">
      <b>Customer view</b><span>— what the customer sees for</span>
      <select name="id" defaultValue={id || ''} style={{ width: 'auto' }}>{(accounts || []).map((a) => <option key={a.id} value={a.id}>{a.deal_id} · {a.name}</option>)}</select>
      <button className="btn s">Show</button><span className="sub">{demo ? 'Demo deal: you can send requests from here as a test. They are saved and emailed like a customer\'s, marked "(owner test)".' : 'Real deal: preview only, buttons here don\'t send anything.'}</span>
    </form>
    {q.ok && <div className="msg ok" style={{ marginTop: 10 }}>{q.ok}</div>}{q.err && <div className="msg err" style={{ marginTop: 10 }}>{q.err}</div>}
    {r && <SignCard contracts={contracts} me="" action={null} />}
    {r ? <CustomerView a={r.a} c={r.c} requests={r.requests} offers={r.offers} renewals={r.renewals} docs={docs} actions={actions || undefined} preview /> : <div className="empty">No accounts yet.</div>}
  </>);
}

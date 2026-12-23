import { ownerOnly } from '../owner';
import { loadOne } from '@/lib/data';
import CustomerView from '@/app/customer-view';
import { merchantDocs } from '@/lib/merchant-docs';

export const dynamic = 'force-dynamic';

// Shows exactly what a customer sees for one account. Read-only: nothing can be sent from here.
export default async function ViewAsCustomer({ searchParams }) {
  const q = await searchParams;
  const { sb } = await ownerOnly();
  const { data: accounts } = await sb.from('accounts').select('id,deal_id,name').order('deal_id');
  const id = q.id || accounts?.[0]?.id;
  const r = id ? await loadOne(sb, id) : null;
  const docs = id ? await merchantDocs(sb, id) : [];
  return (<>
    <form className="preview-bar row" method="get">
      <b>Customer view</b><span>— what the customer sees for</span>
      <select name="id" defaultValue={id || ''} style={{ width: 'auto' }}>{(accounts || []).map((a) => <option key={a.id} value={a.id}>{a.deal_id} · {a.name}</option>)}</select>
      <button className="btn s">Show</button><span className="sub">Preview only: buttons here don't send anything.</span>
    </form>
    {r ? <CustomerView a={r.a} c={r.c} requests={r.requests} offers={r.offers} docs={docs} /> : <div className="empty">No accounts yet.</div>}
  </>);
}

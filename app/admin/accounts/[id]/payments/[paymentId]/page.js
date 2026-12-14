import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staffOnly } from '../../../../guard';
import { loadOne } from '@/lib/data';
import { updatePayment, deletePayment } from '../../../../actions';
import { Money, ConfirmButton } from '@/app/inputs';

export const dynamic = 'force-dynamic';

export default async function EditPayment({ params, searchParams }) {
  const { id, paymentId } = await params; const q = await searchParams;
  const { sb } = await staffOnly();
  const r = await loadOne(sb, id);
  const p = r?.a.payments.find((x) => x.id === paymentId);
  if (!p) notFound();
  return (<>
    <Link className="back" href={`/admin/accounts/${id}`}>← {r.a.name}</Link>
    <h1>Edit payment</h1>
    <div className="sub">All payments are re-applied in date order after you save.</div>
    {q.err && <div className="err">{q.err}</div>}
    <form action={updatePayment} className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      <input type="hidden" name="account_id" value={id} /><input type="hidden" name="payment_id" value={p.id} />
      <div className="f2">
        <div><label>Amount</label><Money name="amount" required defaultValue={p.amount} /></div>
        <div><label>Payment date</label><input name="date" type="date" required defaultValue={p.date} /></div>
        <div><label>Status</label><select name="status" defaultValue={p.status}><option value="pending">Pending</option><option value="cleared">Cleared</option><option value="returned">Returned</option></select></div>
        <div><label>Method</label><select name="method" defaultValue={p.method}><option>ACH</option><option>Wire</option><option>Check</option><option>Other</option></select></div>
        <div><label>Cleared date</label><input name="clear_date" type="date" defaultValue={p.clearDate || ''} /></div>
        <div><label>Return code (if returned)</label><input name="ret_code" maxLength={3} placeholder="R01" defaultValue={p.retCode || ''} /></div>
        <div><label>Return date</label><input name="ret_date" type="date" defaultValue={p.retDate || ''} /></div>
        <div><label>Type</label><select name="kind" defaultValue={p.kind}><option value="regular">Scheduled payment</option><option value="paydown">Paydown (extra)</option></select></div>
        <div><label>Paydown applies to</label><select name="target" defaultValue={p.target || r.a.pdTarget}>
          <option value="oldest">Oldest draws first</option><option value="newest">Newest draws first</option><option value="prorata">Pro rata</option>
          {r.a.draws.map((d, i) => <option key={d.id} value={d.id}>Draw #{i + 1} only</option>)}</select></div>
        <div><label>Paydown effect</label><select name="effect" defaultValue={p.effect || r.a.pdEffect}><option value="reamortize">Lower the weekly payment</option><option value="shorten">Keep payment, finish sooner</option></select></div>
        <div><label>Reference</label><input name="ref" defaultValue={p.ref || ''} /></div>
        <div><label>Trace number</label><input name="trace" defaultValue={p.trace || ''} /></div>
      </div>
      <label>Note</label><input name="note" defaultValue={p.note || ''} />
      <button className="btn p" style={{ marginTop: 16 }}>Save payment</button>
    </form>
    <form action={deletePayment} style={{ marginTop: 16 }}>
      <input type="hidden" name="account_id" value={id} /><input type="hidden" name="payment_id" value={p.id} />
      <ConfirmButton message="Delete this payment? Balances will be recalculated. The change is kept in the audit log.">Delete payment</ConfirmButton>
    </form>
  </>);
}

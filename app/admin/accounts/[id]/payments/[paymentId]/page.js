import PaydownFields from '../../paydown-fields';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staffOnly } from '../../../../guard';
import { loadOne } from '@/lib/data';
import { updatePayment, deletePayment, addFee } from '../../../../actions';
import { Money, ConfirmButton } from '@/app/inputs';

export const dynamic = 'force-dynamic';

export default async function EditPayment({ params, searchParams }) {
  const { id, paymentId } = await params; const q = await searchParams;
  const { sb } = await staffOnly();
  const r = await loadOne(sb, id);
  const p = r?.a.payments.find((x) => x.id === paymentId);
  if (!p) notFound();
  const fix = p.method !== 'Discount' && p.status === 'cleared';
  if (p.status === 'reversed') return (<>
    <Link className="back" href={`/admin/accounts/${id}`}>← {r.a.name}</Link>
    <h1>Reversed payment</h1>
    <div className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      <p>{p.method} payment of ${p.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} dated {p.date}, reversed on {p.reversedOn}{p.reversedReason ? ` (${p.reversedReason})` : ''}.</p>
      <p className="sub small">A reversed payment stays in the history as it was, with an offsetting entry on the day it was reversed. It no longer counts toward the balance.</p>
    </div>
  </>);
  return (<>
    <Link className="back" href={`/admin/accounts/${id}`}>← {r.a.name}</Link>
    <h1>Edit payment</h1>
    <div className="sub">All payments are re-applied in date order after you save.</div>
    {fix && <div className="card" style={{ marginTop: 12, maxWidth: 760, borderColor: 'var(--warn, #c90)' }}>
      This payment has cleared. Changing its amount, date, type or how it's applied won't rewrite it: the original stays in the history as
      reversed, and a corrected payment is recorded, both posted today. Notes and references change in place.</div>}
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
        <div><label>Type</label><select name="kind" defaultValue={p.kind}><option value="regular">Scheduled {r.a.product === 'mca' ? 'remittance' : 'payment'}</option><option value="paydown">Paydown (extra)</option></select></div>
        <PaydownFields a={r.a} c={r.c} target={p.target} effect={p.effect} />
        <div><label>Reference</label><input name="ref" defaultValue={p.ref || ''} /></div>
        <div><label>Trace number</label><input name="trace" defaultValue={p.trace || ''} /></div>
      </div>
      <label>Note</label><input name="note" defaultValue={p.note || ''} />
      {fix && <><label>Reason for a correction (shown on the reversed payment)</label><input name="reason" placeholder="e.g. Wrong amount keyed" /></>}
      <button className="btn p" style={{ marginTop: 16 }}>Save payment</button>
    </form>
    <form action={addFee} className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      <input type="hidden" name="account_id" value={id} />
      <h2>Add a fee to this {r.a.product === 'mca' ? 'remittance' : 'payment'}</h2>
      <div className="sub small">Dated the same day, it shows directly under this {r.a.product === 'mca' ? 'remittance' : 'payment'} on the deal. A returned {r.a.product === 'mca' ? 'remittance' : 'payment'} already gets the automatic NSF fee: don't add it twice.</div>
      <div className="f2" style={{ marginTop: 8 }}>
        <div><label>Amount</label><Money name="amount" required /></div>
        <div><label>Date</label><input name="date" type="date" required defaultValue={p.date} /></div>
        <div><label>Description</label><input name="desc" required /></div>
      </div>
      <button className="btn" style={{ marginTop: 12 }}>Add fee</button>
    </form>
    <form action={deletePayment} style={{ marginTop: 16 }}>
      <input type="hidden" name="account_id" value={id} /><input type="hidden" name="payment_id" value={p.id} />
      {fix ? <><input name="reason" placeholder="Reason for reversing" style={{ maxWidth: 320, marginRight: 8 }} />
        <ConfirmButton message="Reverse this payment? It stays in the history with an offsetting entry today, and stops counting toward the balance.">Reverse payment</ConfirmButton></>
        : <ConfirmButton message="Delete this payment? Balances will be recalculated. The change is kept in the audit log.">Delete payment</ConfirmButton>}
    </form>
  </>);
}

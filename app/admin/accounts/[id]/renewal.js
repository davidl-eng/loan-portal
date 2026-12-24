import { createRenewal, withdrawRenewal } from '../../actions';
import { Money, Pct, ConfirmButton } from '@/app/inputs';
import { money, fdate } from '@/lib/fmt';
import { isDemoDeal, sampleBank } from '@/lib/plaidsample.mjs';

const STATUS = { sent: 'Waiting on the client', interested: 'Client is interested', declined: 'Client said not now', withdrawn: 'Withdrawn' };
const plus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// More funding for this client: tell them they're eligible, or offer a renewal with terms (and the contract pre-filled).
// The client sees it in their portal and answers it; the email goes to them and any brokers ticked.
export default async function Renewal({ sb, a, c, renewals, today, canEdit }) {
  const mca = a.product === 'mca', last = a.draws.at(-1) || {};
  const { data: db } = await sb.from('deal_brokers').select('broker_id').eq('account_id', a.id);
  const ids = [...new Set((db || []).map((x) => x.broker_id).filter(Boolean))];
  const { data: brokers } = ids.length ? await sb.from('brokers').select('id,name,email').in('id', ids) : { data: [] };
  // bank data, where there is some (sample data on demo deals until Plaid is connected)
  let bank = null; try { if (isDemoDeal(a)) bank = sampleBank(a, c, today); } catch { bank = null; }
  const dep = bank ? bank.deposits30 : null;
  const paidPct = c.payoff > 0 ? Math.round((1 - c.payoff / Math.max(1, a.draws.reduce((t, d) => t + d.amount * (d.factor || 1), 0))) * 100) : 100;
  return (<div className="card">
    <div className="sub small">Tell the client they&apos;re eligible for more funding, or offer a renewal with terms. They see it in their portal with an <b>I&apos;m interested</b> button, and you get an email when they answer.</div>
    <div className="small" style={{ marginTop: 6 }}>Now: {money(c.payoff)} left to collect{mca ? ` (about ${Math.max(0, paidPct)}% paid in)` : `, ${money(c.available)} available on the line`}.
      {dep != null ? <> Bank data: {money(dep)} deposited in the last 30 days{bank.sample ? ' (sample)' : ''}.</> : <span className="sub"> Bank data: Plaid not connected.</span>}</div>
    {renewals.length > 0 && <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Sent</th><th>Offer</th><th>Status</th><th>Open until</th><th></th></tr></thead><tbody>
      {renewals.map((o) => <tr key={o.id}><td>{fdate(o.created_at.slice(0, 10))}</td>
        <td>{o.kind === 'available' ? 'Eligible for more funding' : <>{money(o.amount)}{o.factor ? ` × ${Number(o.factor).toFixed(2)}` : ''}, {o.payments} × {money(o.pay_amount)}{Number(o.payoff) > 0 ? `, pays off ${money(o.payoff)}` : ''}, nets {money(o.net)}</>}{o.contract_id ? ' · contract made' : ''}{o.broker_emails?.length ? ' · broker told' : ''}</td>
        <td><span className={'tag' + (o.status === 'interested' ? ' ok' : '')}>{STATUS[o.status]}</span></td><td>{o.expires ? fdate(o.expires) : ''}</td>
        <td>{canEdit && o.status !== 'withdrawn' && <form action={withdrawRenewal}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="offer_id" value={o.id} /><ConfirmButton className="btn s" message="Withdraw this offer? The client stops seeing it.">Withdraw</ConfirmButton></form>}</td></tr>)}
    </tbody></table>}
    {canEdit && <form action={createRenewal} style={{ marginTop: 12 }}>
      <input type="hidden" name="account_id" value={a.id} />
      <label className="small" style={{ display: 'block', fontWeight: 400 }}><input type="radio" name="kind" value="available" defaultChecked style={{ width: 'auto', marginRight: 6 }} /><b>Eligible for more funding</b>: a note, no terms. They tap &quot;I&apos;m interested&quot; and underwriting follows up.</label>
      <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 4 }}><input type="radio" name="kind" value="terms" style={{ width: 'auto', marginRight: 6 }} /><b>Renewal with terms</b> (fill in below)</label>
      <div className="grid g6" style={{ gap: 10, marginTop: 8 }}>
        <div><label>{mca ? 'New purchase price' : 'New amount'}</label><Money name="amount" defaultValue={last.amount || ''} /></div>
        {mca ? <div><label>Factor</label><input name="factor" inputMode="decimal" defaultValue={last.factor ? Number(last.factor).toFixed(2) : ''} /></div>
          : <div><label>Rate %</label><Pct name="rate" defaultValue={a.defRate ? (a.defRate * 100).toFixed(2) : ''} /></div>}
        <div><label>Number of payments</label><input name="payments" inputMode="numeric" defaultValue={last.term || ''} /></div>
        <div><label>Payment (blank: worked out)</label><Money name="pay_amount" /></div>
        <div><label>Fee %</label><Pct name="fee" defaultValue={last.feePct ? (last.feePct * 100).toFixed(2) : ''} /></div>
        <div><label>Offer open until</label><input type="date" name="expires" defaultValue={plus(today, 14)} /></div>
      </div>
      {c.payoff > 0.004 && <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 8 }}><input type="checkbox" name="pay_off" defaultChecked style={{ width: 'auto', marginRight: 6 }} />Pay off the current balance ({money(c.payoff)}) from the new funding</label>}
      {mca && <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 4 }}><input type="checkbox" name="make_docs" defaultChecked style={{ width: 'auto', marginRight: 6 }} />Make the renewal contract, pre-filled from the deal (the payoff goes in as the prior balance)</label>}
      {mca && <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 4, marginLeft: 22 }}><input type="checkbox" name="send_docs" defaultChecked style={{ width: 'auto', marginRight: 6 }} />Put it in their portal to sign now (untick to check the draft under Contracts first)</label>}
      <label style={{ marginTop: 8 }}>Message to the client (optional)</label><input name="note" maxLength={1000} placeholder="e.g. Thanks for paying on time. Happy to fund more when you need it." />
      <div style={{ marginTop: 8 }}>
        <label className="small" style={{ display: 'block', fontWeight: 400 }}><input type="checkbox" name="email_client" defaultChecked style={{ width: 'auto', marginRight: 6 }} />Email the client (their portal logins and {a.email || 'the deal email'})</label>
        {(brokers || []).map((b) => <label key={b.id} className="small" style={{ display: 'block', fontWeight: 400 }}><input type="checkbox" name="broker" value={b.id} disabled={!b.email} style={{ width: 'auto', marginRight: 6 }} />Also email the broker: {b.name}{b.email ? ` (${b.email})` : ' (no email on file)'}</label>)}
      </div>
      <button className="btn p" style={{ marginTop: 10 }}>Send the offer</button>
    </form>}
  </div>);
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staffOnly } from '../../guard';
import { loadOne } from '@/lib/data';
import { T, DAYS } from '@/lib/engine.mjs';
import { money, fdate, pct, todayNY } from '@/lib/fmt';
import { Kpi, DrawTable, PaymentTable } from '@/app/components';
import { addDraw, addPayment, addFee, setPaymentStatus, markDisbursed, setStatus, decideRequest } from '../../actions';

export const dynamic = 'force-dynamic';

export default async function Account({ params, searchParams }) {
  const { id } = await params; const q = await searchParams;
  const { sb } = await staffOnly();
  const r = await loadOne(sb, id);
  if (!r) notFound();
  const { a, c, requests } = r; const today = todayNY();
  const Hidden = () => <input type="hidden" name="account_id" value={a.id} />;
  const payActions = (p) => p.status === 'pending' ? (
    <span className="row" style={{ gap: 4 }}>
      <form action={setPaymentStatus}><Hidden /><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="status" value="cleared" /><button className="btn s">Cleared</button></form>
      <form action={setPaymentStatus} className="row" style={{ gap: 4 }}><Hidden /><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="status" value="returned" />
        <input name="code" placeholder="R01" maxLength={3} style={{ width: 52, padding: '3px 6px' }} /><button className="btn s d">Returned</button></form>
    </span>) : (
    <form action={setPaymentStatus}><Hidden /><input type="hidden" name="payment_id" value={p.id} /><input type="hidden" name="status" value="pending" /><button className="btn s">Undo</button></form>);
  const drawActions = (d) => (
    <form action={markDisbursed} className="row" style={{ gap: 4 }}><Hidden /><input type="hidden" name="draw_id" value={d.id} />
      <input name="ref" placeholder="Wire/ACH ref" style={{ width: 100, padding: '3px 6px' }} /><button className="btn s">Mark funded</button></form>);
  const pend = requests.filter((x) => x.status === 'pending');

  return (<>
    <Link className="back" href="/admin">← Portfolio</Link>
    <div className="row"><div>
      <h1>{a.name} <span className="mono sub small">{a.dealId}</span></h1>
      <div className="sub">{a.mode === 'mca' ? 'MCA documents' : 'Loan documents'} · {a.contact || 'No contact'} · {a.email || 'No email'} · Payments every {DAYS[a.payDay]}</div>
    </div><span className="sp" />
      <form action={setStatus} className="row" style={{ gap: 6 }}><Hidden />
        <span className={'tag ' + (a.status === 'active' ? 'ok' : 'warn')}>{a.status}</span>
        <select name="status" defaultValue={a.status} style={{ width: 'auto' }}><option value="active">Active</option><option value="frozen">Frozen (no draws)</option><option value="closed">Closed</option></select>
        <button className="btn s">Change</button></form>
    </div>
    {q.err && <div className="err card" style={{ marginTop: 12 }}>{q.err}</div>}
    {q.ok && <div className="note" style={{ marginTop: 12 }}>{q.ok}</div>}

    <div className="grid g6" style={{ marginTop: 16 }}>
      <Kpi l={T(a, 'limit')} v={money(a.limit)} s={`${pct(c.util, 0)} used`} />
      <Kpi l={T(a, 'available')} v={money(c.available)} />
      <Kpi l={T(a, 'outstanding')} v={money(c.outstanding)} />
      <Kpi l={T(a, 'payoff') + ' (RTR)'} v={money(c.payoff)} />
      <Kpi l={T(a, 'next')} v={c.nextDate ? money(c.nextAmt) : '—'} s={c.nextDate ? fdate(c.nextDate) : ''} />
      <Kpi l={T(a, 'pastDue')} v={money(c.pastDue)} s={c.dpd ? `${c.dpd} days` : ''} />
    </div>

    {pend.length > 0 && <div className="card" style={{ marginTop: 16 }}><h2>Customer requests</h2>
      <table className="tight"><tbody>{pend.map((x) => <tr key={x.id}><td>{fdate(x.req_date)}</td><td>{x.kind}</td><td className="num">{money(x.amount)}</td><td>{x.note}</td>
        <td className="nw"><form action={decideRequest} className="row" style={{ gap: 4 }}><Hidden /><input type="hidden" name="request_id" value={x.id} />
          <button name="decision" value="approved" className="btn s">Approve</button><button name="decision" value="declined" className="btn s d">Decline</button></form></td></tr>)}</tbody></table></div>}

    <div className="card" style={{ marginTop: 16 }}><h2>{T(a, 'draw')}s</h2><DrawTable a={a} c={c} staff actions={drawActions} /></div>
    <div className="card" style={{ marginTop: 16 }}><h2>{T(a, 'payments')}</h2><PaymentTable a={a} c={c} staff actions={payActions} /></div>

    <div className="grid g2" style={{ marginTop: 16 }}>
      <form action={addDraw} className="card"><Hidden /><h2>New draw</h2>
        <div className="sub small">Available now: {money(c.available)}. Leave rate, term and fee blank to use the account's terms ({pct(a.defRate)}, {a.defTerm} weeks, {pct(a.drawFeePct)} fee).</div>
        <div className="f2">
          <div><label>Amount</label><input name="amount" inputMode="decimal" required /></div>
          <div><label>Date</label><input name="date" type="date" defaultValue={today} required /></div>
          <div><label>Annual rate %</label><input name="rate" inputMode="decimal" placeholder={(a.defRate * 100).toFixed(4)} /></div>
          <div><label>Weeks</label><input name="term" inputMode="numeric" placeholder={a.defTerm} /></div>
          <div><label>Draw fee %</label><input name="fee" inputMode="decimal" placeholder={(a.drawFeePct * 100).toFixed(2)} /></div>
          <div><label>Note</label><input name="note" /></div>
        </div>
        <button className="btn p" style={{ marginTop: 14 }} disabled={a.status !== 'active'}>Add draw</button>
      </form>

      <form action={addPayment} className="card"><Hidden /><h2>Record payment</h2>
        <div className="f2">
          <div><label>Amount</label><input name="amount" inputMode="decimal" required /></div>
          <div><label>Date</label><input name="date" type="date" defaultValue={today} required /></div>
          <div><label>Status</label><select name="status"><option value="pending">Pending (sent to bank)</option><option value="cleared">Cleared</option></select></div>
          <div><label>Method</label><select name="method"><option>ACH</option><option>Wire</option><option>Check</option><option>Other</option></select></div>
          <div><label>Type</label><select name="kind"><option value="regular">Scheduled payment</option><option value="paydown">Paydown (extra)</option></select></div>
          <div><label>Reference</label><input name="ref" placeholder="Check #, trace #" /></div>
          <div><label>Paydown applies to</label><select name="target" defaultValue={a.pdTarget}>
            <option value="oldest">Oldest draws first</option><option value="newest">Newest draws first</option><option value="prorata">Pro rata</option>
            {a.draws.map((d, i) => <option key={d.id} value={d.id}>Draw #{i + 1} only</option>)}</select></div>
          <div><label>Paydown effect</label><select name="effect" defaultValue={a.pdEffect}><option value="reamortize">Lower the weekly payment</option><option value="shorten">Keep payment, finish sooner</option></select></div>
        </div>
        <button className="btn p" style={{ marginTop: 14 }}>Record payment</button>
      </form>

      <form action={addFee} className="card"><Hidden /><h2>Add fee</h2>
        <div className="f2">
          <div><label>Amount</label><input name="amount" inputMode="decimal" required /></div>
          <div><label>Date</label><input name="date" type="date" defaultValue={today} required /></div>
        </div>
        <label>Description</label><input name="desc" required />
        <button className="btn" style={{ marginTop: 14 }}>Add fee</button>
        {a.fees.length > 0 && <table className="tight" style={{ marginTop: 12 }}><tbody>{a.fees.map((f) => <tr key={f.id}><td>{fdate(f.date)}</td><td>{f.desc}</td><td className="num">{money(f.amount)}</td></tr>)}</tbody></table>}
      </form>

      <div className="card"><h2>Terms</h2>
        <div className="preview" style={{ marginTop: 0 }}>
          <div><span>{T(a, 'limit')}</span><b>{money(a.limit)}</b></div>
          <div><span>Default rate</span><b>{pct(a.defRate)}</b></div>
          <div><span>Default term</span><b>{a.defTerm} weeks</b></div>
          <div><span>Draw fee</span><b>{pct(a.drawFeePct)}</b></div>
          <div><span>Origination fee</span><b>{pct(a.origPct)}</b></div>
          <div><span>Returned payment fee</span><b>{money(a.nsfFee)}</b></div>
          <div><span>Early payoff discount</span><b>{pct(a.epd)}</b></div>
          <div><span>Line expires</span><b>{fdate(a.expires)}</b></div>
        </div>
      </div>
    </div>
  </>);
}

import { r2 } from '@/lib/engine.mjs';
import { T, freqWord } from '@/lib/engine.mjs';
import { money, fdate, todayNY } from '@/lib/fmt';
import { Kpi, DrawTable, PaymentTable, DrawLedger } from '@/app/components';
import PaydownCalc from '@/app/paydown-calc';
import { Money } from '@/app/inputs';
import PayRequest from '@/app/pay-request';
import OfferCard from '@/app/offer-card';

// The customer's screen. Staff previews pass no actions, so nothing can be sent from a preview.
export default function CustomerView({ a, c, requests = [], offers = [], q = {}, actions, instructions }) {
  const disc = a.payments.filter((p) => p.method === 'Discount' && p.status === 'cleared').reduce((t, p) => t + p.amount, 0);
  const paid = c.prinPaid + c.intPaid + c.feesPaid - disc;   // discounts aren't money paid
  const open = requests.filter((x) => x.status === 'pending');
  return (<>
    <h1>{a.name}</h1><div className="sub">Account {a.dealId}</div>
    {q.err && <div className="err">{q.err}</div>}{q.ok && <div className="note" style={{ marginTop: 12 }}>{q.ok}</div>}
    <div className="grid g6" style={{ marginTop: 16 }}>
      {a.product === 'mca' ? <><Kpi hero l="Outstanding RTR" v={money(c.payoff)} s={`of ${money(r2(a.draws.reduce((t, d) => t + d.amount * (d.factor || 1), 0)))} purchased amount`} /></>
        : <><Kpi hero l={T(a, 'available')} v={money(c.available)} s={`of ${money(a.limit)} ${T(a, 'limit').toLowerCase()}`} />
      <Kpi l={'Total ' + T(a, 'payoff')} v={money(c.payoff)} s={T(a, 'rtr')} /></>}
      <Kpi l={T(a, 'next')} v={c.nextDate ? money(c.nextAmt) : '—'} s={c.nextDate ? fdate(c.nextDate) : ''} />
      <Kpi l={T(a, 'paidToDate')} v={money(paid)} />
    </div>
    {offers.filter((o) => ['offered', 'accepted'].includes(o.status)).map((o) => <OfferCard key={o.id} o={o} mode={a.mode} drawIds={a.draws.map((d) => d.id)} owed={Object.fromEntries(a.draws.map((d) => [d.id, c.perDraw[d.id].remaining]))} owedAll={c.remaining} action={actions?.acceptOffer} />)}
    {c.payoff > 0.004 && <PayRequest action={actions?.requestPayment} next={c.nextAmt} nextDate={c.nextDate ? fdate(c.nextDate) : ''} pastDue={0} payoff={c.payoff} today={todayNY()}
      draws={a.draws.map((d, i) => ({ id: d.id, n: i + 1, owed: c.perDraw[d.id].remaining > 0.004 ? c.perDraw[d.id].payoff : 0 }))} instructions={instructions} word={T(a, 'payment').toLowerCase()}
      disabled={!actions || a.status === 'closed'} pending={requests.filter((x) => x.kind === 'payment' && x.status === 'pending')} />}
    <div className="card" style={{ marginTop: 16 }}><h2>My draws</h2><DrawTable a={a} c={c} /></div>
    <div className="card" style={{ marginTop: 16 }}><h2>My {T(a, 'payments').toLowerCase()}</h2><PaymentTable a={a} c={c} /></div>
    {a.payments.length > 0 && a.product !== 'mca' && <details className="card fold" style={{ marginTop: 16 }}><summary><b>How each {T(a, 'payment').toLowerCase()} was applied to each draw</b></summary><div style={{ marginTop: 10 }}><DrawLedger a={a} c={c} /></div></details>}
    {c.payoff > 0.004 && <details className="card fold" style={{ marginTop: 16 }}>
      <summary><h2 style={{ display: 'inline' }}>Paydown calculator</h2> <span className="sub small">See how an extra payment would lower your {freqWord(a)} payment</span></summary>
      <div style={{ marginTop: 12 }}><PaydownCalc a={a} asOf={todayNY()} requestAction={actions && a.status !== 'closed' ? actions.requestPaydown : null} /></div></details>}
    <form action={actions?.requestDraw} className="card" style={{ marginTop: 16, maxWidth: 520 }}>
      <h2>{T(a, 'reqDraw')}</h2>
      <div className="sub small">Up to {money(c.available)} available. Each draw needs our approval and a signed confirmation.</div>
      <label>Amount</label><Money name="amount" required />
      <label>Note (optional)</label><input name="note" maxLength={500} />
      <button className="btn p" style={{ marginTop: 12 }} disabled={!actions || a.status !== 'active'}>Send request</button>
      {open.filter((x) => x.kind === 'draw').length > 0 && <div className="sub small" style={{ marginTop: 10 }}>Pending: {open.filter((x) => x.kind === 'draw').map((x) => money(x.amount)).join(', ')}</div>}
    </form>
    <div className="disc">{T(a, 'disclosure')}</div>
  </>);
}

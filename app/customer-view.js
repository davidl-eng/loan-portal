import { r2 } from '@/lib/engine.mjs';
import { T, freqWord } from '@/lib/engine.mjs';
import { money, fdate, todayNY } from '@/lib/fmt';
import { Kpi, DrawTable, PaymentTable, DrawLedger } from '@/app/components';
import PaydownCalc from '@/app/paydown-calc';
import PayRequest from '@/app/pay-request';
import DrawRequest from '@/app/draw-request';
import ConfirmOffer from '@/app/confirm-offer';
import OfferCard from '@/app/offer-card';

// Only what the draw confirmation needs goes to the browser.
export const drawTermsOf = (a) => ({ mode: a.mode, name: a.name, legalName: a.legalName, agreementDate: a.agreementDate, payFreq: a.payFreq, payDay: a.payDay, defRate: a.defRate, defTerm: a.defTerm,
  drawFeePct: a.drawFeePct, origPct: a.origPct, limit: a.limit, nsfFee: a.nsfFee, monthlyRevenue: a.monthlyRevenue, draws: a.draws.map((d) => ({ factor: d.factor || 0 })) });

// The customer's screen. Staff previews pass no actions, so nothing can be sent from a preview.
import RenewalCard from './renewal-card';
export default function CustomerView({ a, c, requests = [], offers = [], renewals = [], q = {}, actions, instructions, docs = [], toConfirm = [], preview = false }) {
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
    {renewals.filter((o) => o.status !== 'withdrawn' && (!o.expires || o.expires >= todayNY())).slice(0, 1).map((o) => <RenewalCard key={o.id} o={o} a={a} action={actions?.respondRenewal} preview={preview} />)}
    {offers.filter((o) => ['offered', 'accepted'].includes(o.status)).map((o) => <OfferCard key={o.id} o={o} mode={a.mode} oneTime={a.product === 'mca'} drawIds={a.draws.map((d) => d.id)} owed={Object.fromEntries(a.draws.map((d) => [d.id, c.perDraw[d.id].remaining]))} owedAll={c.remaining} action={actions?.acceptOffer} />)}
    {(() => {  // draws approved and on their way (or just sent); requests declined in the last 2 days
      const t = todayNY(), ago = (d) => (new Date(t) - new Date(d)) / 864e5;
      // shown from approval until it's sent, then for 2 days after; never once its first payment has come due
      const firstOf = (d) => c.inst.filter((x) => x.drawId === d.id).map((x) => x.date).sort()[0];
      const coming = a.draws.map((d, i) => ({ d, i })).filter(({ d }) => ago(d.date) <= 2 && !(firstOf(d) && firstOf(d) <= t));
      const declined = requests.filter((x) => x.kind === 'draw' && x.status === 'declined' && x.decided_at && ago(String(x.decided_at).slice(0, 10)) <= 2);
      if (a.product === 'mca' || (!coming.length && !declined.length)) return null;   // an MCA is one funding: no draws to announce
      return <div className="card" style={{ marginTop: 16, borderColor: '#9db4f0', background: '#f3f6fd' }}><h2>Your {T(a, 'draw').toLowerCase()}s</h2>
        {coming.map(({ d, i }) => { const p = c.perDraw[d.id], fee = r2(d.amount - p.net);
          return <div key={d.id} style={{ marginTop: 8 }}>{d.disbursed
            ? <><b>✓ Sent: {T(a, 'draw')} #{i + 1}, {money(p.net)}</b> was sent to your bank account on {fdate(d.date)}{d.disbursedRef ? ` (${d.disbursedRef})` : ''}.</>
            : <><b>Approved: {T(a, 'draw')} #{i + 1} for {money(d.amount)}</b>. We&apos;re sending <b>{money(p.net)}</b>{fee > 0.004 ? ` (after the ${money(fee)} fee)` : ''} by ACH to your bank account on file, dated <b>{fdate(d.date)}</b>.
              <div className="sub small">ACH deposits usually show the same day; allow until the end of the next business day.</div>
              {(() => { const f = c.inst.filter((x) => x.drawId === d.id).map((x) => x.date).sort()[0]; if (!f) return null;
                const tot = r2(c.inst.filter((x) => x.date === f).reduce((t, x) => t + x.due, 0)), word = `${freqWord(a)} ${T(a, 'payment').toLowerCase()}`;
                return <div className="small" style={{ marginTop: 4 }}>Your new {word}, including this {T(a, 'draw').toLowerCase()}: <b>{money(tot)}</b>, starting <b>{fdate(f)}</b>. See <a href="#my-draws">My draws</a> below for the adjusted {T(a, 'payment').toLowerCase()} on each {T(a, 'draw').toLowerCase()}.</div>; })()}</>}</div>; })}
        {declined.map((x) => <div key={x.id} style={{ marginTop: 8 }}><b>Not approved:</b> your request for {money(Number(x.amount))} on {fdate(String(x.created_at).slice(0, 10))}. Please contact us if you have questions.</div>)}
      </div>;
    })()}
    {toConfirm.map((x) => <ConfirmOffer key={x.id} id={x.id} doc={x.doc} note={x.note} merchant={a.legalName || a.name} action={actions?.confirmDraw} disabled={!actions?.confirmDraw} />)}
    <div className="grid g2" style={{ alignItems: 'start' }}>
    {a.product !== 'mca' && a.status === 'active' && <DrawRequest a={drawTermsOf(a)} c={{ available: c.available, weeklyNow: c.weeklyNow }} today={todayNY()} action={actions?.requestDraw} disabled={!actions} label={T(a, 'reqDraw')}
      confBase={preview ? `/admin/accounts/${a.id}/requests/` : '/portal/confirmations/'} pending={open.filter((x) => x.kind === 'draw' && !(x.confirmation?.offer && !x.confirmation?.signed))} />}
    {c.payoff > 0.004 && <PayRequest action={actions?.requestPayment} next={c.nextAmt} nextDate={c.nextDate ? fdate(c.nextDate) : ''} pastDue={0} payoff={c.payoff} today={todayNY()}
      draws={a.draws.map((d, i) => ({ id: d.id, n: i + 1, owed: c.perDraw[d.id].remaining > 0.004 ? c.perDraw[d.id].payoff : 0 }))} instructions={instructions} word={T(a, 'payment').toLowerCase()}
      disabled={!actions || a.status === 'closed'} pending={requests.filter((x) => x.kind === 'payment' && x.status === 'pending')} />}
    </div>
    <div className="card" id="my-draws" style={{ marginTop: 16 }}><h2>{a.product === 'mca' ? 'My advance' : 'My draws'}</h2><DrawTable a={a} c={c} /></div>
    <div className="card" style={{ marginTop: 16 }}><h2>My {T(a, 'payments').toLowerCase()}</h2><PaymentTable a={a} c={c} /></div>
    {a.payments.length > 0 && a.product !== 'mca' && <details className="card fold" style={{ marginTop: 16 }}><summary><b>How each {T(a, 'payment').toLowerCase()} was applied to each draw</b></summary><div style={{ marginTop: 10 }}><DrawLedger a={a} c={c} /></div></details>}
    {c.payoff > 0.004 && a.product !== 'mca' && <details className="card fold" style={{ marginTop: 16 }}>
      <summary><h2 style={{ display: 'inline' }}>Paydown calculator</h2> <span className="sub small">See how an extra payment would lower your {freqWord(a)} payment</span></summary>
      <div style={{ marginTop: 12 }}><PaydownCalc a={a} asOf={todayNY()} requestAction={actions && a.status !== 'closed' ? actions.requestPaydown : null} /></div></details>}
    {(() => { const conf = requests.filter((x) => x.confirmation?.signed).map((x) => ({ id: 'r' + x.id, date: x.req_date, title: `${x.confirmation.kind === 'mca' ? 'Draw' : 'Loan'} Confirmation ${x.confirmation.number} · ${money(x.amount)}`,
        type: x.status === 'approved' ? 'Accepted with draw request' : x.status === 'declined' ? 'Draw request declined' : 'Draw request waiting for approval', url: actions && !preview ? `/portal/confirmations/${x.id}` : `/admin/accounts/${a.id}/requests/${x.id}` }));
      const all = [...docs, ...conf].sort((p, q2) => (p.date < q2.date ? 1 : -1));
      return <div className="card" style={{ marginTop: 16 }}><h2>My documents</h2>
        {all.length === 0 ? <div className="sub small">Your agreement, draw confirmations, addendums and letters will appear here.</div>
          : <table className="tight"><tbody>{all.map((d) => <tr key={d.id}><td className="nw">{fdate(d.date)}</td><td>{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.title}</a> : d.title}</td><td className="sub small">{d.type}</td></tr>)}</tbody></table>}
      </div>; })()}
    <div className="disc">{T(a, 'disclosure')}</div>
  </>);
}

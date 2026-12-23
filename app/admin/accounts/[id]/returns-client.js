'use client';
import { useState } from 'react';
import { scenario, combine, meets, maxDiscount, repriceDisc, factorOf, minFactor } from '@/lib/returns.mjs';
import { factorFromRate } from '@/lib/rates';
import { money } from '@/lib/fmt';

const num = (s) => Number(String(s).replace(/[^0-9.]/g, '')) || 0;
const pc = (x, d = 1) => (x * 100).toFixed(d) + '%';
const mx = (x) => x.toFixed(3) + '×';

// oneTime (an MCA product deal, funded once): only a payoff at a revised factor, for the whole advance.
export default function ReturnPlanner({ draws, asOf, daily, broker, targets, canSave, save, accountId, mca, oneTime }) {
  const open = draws.filter((d) => d.R > 0.004);
  const [scope, setScope] = useState('line'), [kind, setKind] = useState(oneTime ? 'reprice' : 'payoff'), [discMode, setDiscMode] = useState('pct');
  const [discTxt, setDiscTxt] = useState('0'), [cashTxt, setCashTxt] = useState(''), [effect, setEffect] = useState('lower');
  const [t, setT] = useState(targets);
  // Broker commission: starts at the deal's broker; type your own to see what a commission does (nothing is saved)
  const [upMode, setUpMode] = useState('pct'), [upTxt, setUpTxt] = useState(broker ? String(+(broker.up * 100).toFixed(3)) : '0'), [trTxt, setTrTxt] = useState(broker ? String(+(broker.tr * 100).toFixed(3)) : '0');
  const [rpMode, setRpMode] = useState('factor'), [rpTxt, setRpTxt] = useState(''), [rpDays, setRpDays] = useState('30'), [rpFrom, setRpFrom] = useState('funded');
  const fin = mca ? 'discount (factor) amount' : 'finance charge';
  const sel0 = scope === 'line' ? open : open.filter((d) => d.id === scope), amt0 = sel0.reduce((s, d) => s + d.amount, 0);
  const sel = sel0.map((d) => { const comm = upMode === 'pct' ? d.amount * num(upTxt) / 100 : amt0 > 0 ? num(upTxt) * d.amount / amt0 : 0;
    return { ...d, commOurs: comm * (d.commFrac ?? 1), trBear: (num(trTxt) / 100) * (d.commFrac ?? 1) }; });
  const F = sel.reduce((s, d) => s + d.F, 0), R = sel.reduce((s, d) => s + d.R, 0);
  const disc = Math.min(1, discMode === 'pct' ? num(discTxt) / 100 : F > 0 ? num(discTxt) / F : 0);
  const freqDays = daily ? 7 / 5 : 7;
  // run a discount on the selected draws; bulk cash is shared across draws by what each still owes
  const run = (x, cashMode = kind) => {
    const cash = cashMode === 'payoff' ? null : cashMode === 'spread' ? 0 : num(cashTxt);
    const res = sel.map((d) => scenario(d, { disc: x, cash: cash == null ? null : R > 0 ? cash * d.R / R : 0, effect: cashMode === 'spread' ? 'lower' : effect, asOf, freqDays }));
    return { ...combine(res), parts: res };
  };
  const base = combine(sel.map((d) => scenario(d, { disc: 0, cash: 0, effect: 'lower', asOf, freqDays })));
  // Re-price: a new factor (or annual rate, turned into a factor over each draw's own term) if paid off within N days
  const per = daily ? 260 : 52, plusDays = (dt) => new Date(new Date(dt).getTime() + (num(rpDays) || 0) * 86400000).toISOString().slice(0, 10);
  const payByOf = (d) => { const p = plusDays(rpFrom === 'funded' ? d.date : asOf); return p < asOf ? asOf : p; }; // paid today at the earliest
  const newF = (d) => rpMode === 'factor' ? num(rpTxt) : factorFromRate(num(rpTxt) / 100, d.term, per);
  const runRp = (fOf) => { const res = sel.map((d) => scenario(d, { disc: repriceDisc(d, fOf(d)), cash: null, asOf, freqDays, payBy: payByOf(d) })); return { ...combine(res), parts: res }; };
  const curF = sel.length === 1 ? factorOf(sel[0]) : null, maxF = Math.max(1, ...sel.map(factorOf));
  const reprice = kind === 'reprice', rpReady = reprice && num(rpTxt) > 0 && sel.every((d) => Number.isFinite(newF(d)) && newF(d) >= 1);
  const now = reprice ? (rpReady ? runRp(newF) : run(0, 'payoff')) : run(disc), best = reprice ? null : maxDiscount((x) => run(x), t);
  const floorF = reprice ? minFactor((f) => runRp(() => f), t, maxF) : null;
  const ok = meets(now, t), commUp = sel.reduce((s, d) => s + d.commOurs, 0), trail = now.parts.reduce((s, p, i) => s + sel[i].trBear * (sel[i].collected + p.pay + p.future), 0);
  const synd = sel.some((d) => d.ours < 0.9999);
  if (!open.length) return <div className="sub">Nothing is owed on this account, so there's nothing to discount.</div>;
  const Row = ({ l, b, n, fmt = money, hint }) => <tr><td>{l}{hint && <div className="sub small">{hint}</div>}</td><td className="num">{b == null ? '' : fmt(b)}</td><td className="num"><b>{fmt(n)}</b></td></tr>;
  return (<div>
    <div className="sub small">{oneTime ? 'Early payoff at a revised factor rate: type the new factor and how many days they have to pay it off, and see the payoff amount and what it does to our return.' : 'Try an offer before you make it: an early payoff discount, a bulk paydown from the client\'s cash, or a discount spread over the payments left.'} Figures are our share only, after broker commission and syndicators. Nothing is saved or shown to the client.</div>
    <div className="f2" style={{ marginTop: 8 }}>
      {!oneTime && <><div><label>Apply to</label><select value={scope} onChange={(e) => setScope(e.target.value)}><option value="line">Whole line ({open.length} open draw{open.length === 1 ? '' : 's'})</option>
        {open.map((d) => <option key={d.id} value={d.id}>{d.label}: {money(d.R)} owed</option>)}</select></div>
      <div><label>Offer</label><select value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="payoff">Pay off in full now</option><option value="bulk">Client pays a lump sum now (bulk paydown)</option><option value="spread">Keep paying: discount lowers the payments left</option><option value="reprice">Re-price: new factor or rate if paid off within a set number of days</option></select></div></>}
      {reprice ? <div><label>New {rpMode === 'factor' ? 'factor rate' : 'annual rate %'}</label><div className="row" style={{ gap: 6 }}>
        <input value={rpTxt} onChange={(e) => setRpTxt(e.target.value)} inputMode="decimal" placeholder={rpMode === 'factor' ? '1.17' : '40'} style={{ width: 120 }} />
        {!oneTime && <select value={rpMode} onChange={(e) => setRpMode(e.target.value)} style={{ width: 'auto' }}><option value="factor">factor</option><option value="rate">annual rate %</option></select>}</div>
        <div className="sub small">{curF ? `${oneTime ? 'This advance' : 'This draw'} is at ${curF.toFixed(4)} now. ` : `Draws are at ${sel.map((d) => factorOf(d).toFixed(2)).join(', ')} now. `}Payments already made count toward the new total.</div>
        <label style={{ marginTop: 6 }}>If paid off within</label><div className="row" style={{ gap: 6 }}>
          <input value={rpDays} onChange={(e) => setRpDays(e.target.value.replace(/\D/g, ''))} inputMode="numeric" style={{ width: 80 }} /><span>days of</span>
          <select value={rpFrom} onChange={(e) => setRpFrom(e.target.value)} style={{ width: 'auto' }}><option value="funded">the funding date</option><option value="today">today</option></select></div>
        <div className="sub small">{sel.map((d) => { const by = plusDays(rpFrom === 'funded' ? d.date : asOf); return `${sel.length > 1 ? d.label.replace(/ \(.*/, '') + ': ' : ''}${by < asOf ? `window ended ${by}` : `pay by ${by}`}`; }).join(' · ')}{rpReady ? `. Payoff ${money(now.pay)}.` : '.'}
          {rpFrom === 'funded' && sel.some((d) => plusDays(d.date) < asOf) && <div>A window that has already ended is shown as if paid today, so you can still see what the offer would cost.</div>}</div></div>
      : <div><label>Discount</label><div className="row" style={{ gap: 6 }}>
        <input value={discTxt} onChange={(e) => setDiscTxt(e.target.value)} inputMode="decimal" style={{ width: 120 }} />
        <select value={discMode} onChange={(e) => setDiscMode(e.target.value)} style={{ width: 'auto' }}><option value="pct">% of unpaid {fin}</option><option value="amt">$ off</option></select></div>
        <div className="sub small">Unpaid {fin}: {money(F)}. {pc(disc)} of it = {money(disc * F)}.</div></div>}
      {kind === 'bulk' && <div><label>Cash the client can pay now</label><input value={cashTxt} onChange={(e) => setCashTxt(e.target.value)} inputMode="decimal" placeholder="$25,000" />
        <select value={effect} onChange={(e) => setEffect(e.target.value)} style={{ marginTop: 6 }}><option value="lower">Lower the payment, same number of payments</option><option value="shorter">Same payment, finish sooner</option></select>
        <div className="sub small">Full payoff at this discount would be {money(now.payoff)}.</div></div>}
    </div>
    <table className="tight" style={{ marginTop: 12 }}><thead><tr><th /><th className="num">As scheduled</th><th className="num">This offer</th></tr></thead><tbody>
      <Row l="Client pays now" b={0} n={now.pay} />
      <Row l="Discount given" b={0} n={now.discGiven} />
      <Row l="Still owed afterwards" b={base.future} n={now.future} />
      <Row l={daily ? 'Daily payment' : 'Weekly payment'} b={base.newPmt} n={now.newPmt} />
      <Row l="Payments left" b={base.newLeft} n={now.newLeft} fmt={(x) => String(x)} />
      <Row l="Our cash out" b={base.out} n={now.out} hint={`Our share of the full amount funded${commUp ? ` + ${money(commUp)} broker upfront commission (out of pocket)` : ''}`} />
      <Row l="Our cash back" b={base.inn} n={now.inn} hint={`Draw and origination fees kept at funding + collected so far + still to come, our share${trail ? `, less ${money(trail)} trailing commission` : ''}${synd ? ', plus servicing fees from syndicators' : ''}`} />
      <Row l="Profit" b={base.profit} n={now.profit} />
      <Row l="Cash-on-cash multiple" b={base.multiple} n={now.multiple} fmt={mx} />
      <Row l="Annualized return" b={base.annual} n={now.annual} fmt={(x) => pc(x)} hint="Simple: profit ÷ cash out ÷ years from funding to the last payment. An early payoff makes this jump because the money comes back sooner; the multiple shows the dollars" />
    </tbody></table>
    {scope !== 'line' && open.length > 1 && (() => {
      const others = open.filter((d) => d.id !== scope), me = sel[0], p = now.parts[0] || {};
      const othersPmt = others.reduce((t, d) => t + d.pmt, 0), othersOwed = others.reduce((t, d) => t + d.R, 0);
      const freed = me && me.R > 0 ? (me.prinOut ?? 0) * Math.min(1, (p.retired || 0) / me.R) : 0;
      const W = daily ? 'Daily' : 'Weekly';
      return <div style={{ marginTop: 14 }}><b>The rest of the line after this offer</b>
        <table className="tight" style={{ marginTop: 6 }}><thead><tr><th /><th className="num">Now</th><th className="num">After</th></tr></thead><tbody>
          <tr><td>{W} payment, whole line</td><td className="num">{money(othersPmt + (me?.pmt || 0))}</td><td className="num"><b>{money(othersPmt + (p.newPmt || 0))}</b></td></tr>
          <tr><td>Still owed, whole line</td><td className="num">{money(othersOwed + (me?.R || 0))}</td><td className="num"><b>{money(othersOwed + (p.future || 0))}</b></td></tr>
          <tr><td>Availability freed up <div className="sub small">This draw's principal paid off goes back to the line</div></td><td /><td className="num"><b>{money(freed)}</b></td></tr>
        </tbody></table>
        <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Other draws (unchanged)</th><th className="num">{W} payment</th><th className="num">Payments left</th><th className="num">Still owed</th><th>Last payment</th></tr></thead><tbody>
          {others.map((d) => <tr key={d.id}><td>{d.label}</td><td className="num">{money(d.pmt)}</td><td className="num">{d.left}</td><td className="num">{money(d.R)}</td><td>{d.endDate || ''}</td></tr>)}</tbody></table></div>;
    })()}
    <div className={'msg ' + (ok ? 'ok' : 'err')} style={{ marginTop: 10 }}>
      {reprice && !rpReady ? 'Enter the new factor or rate to see this offer.' : <>{ok ? 'This offer meets' : 'This offer misses'} the minimum return ({mx(t.minMultiple)} and {pc(t.minAnnual, 0)} a year).</>}{' '}
      {reprice ? (floorF == null ? 'Even at the current pricing this deal doesn\'t meet it.' : <>The lowest factor that still meets it, paid within {num(rpDays) || 0} days, is <b>{floorF.toFixed(4)}</b>.{' '}
        <button type="button" className="btn s" onClick={() => { setRpMode('factor'); setRpTxt((Math.ceil(floorF * 10000) / 10000).toFixed(4)); }}>Use it</button></>)
      : best == null ? 'Even with no discount this deal doesn\'t meet it.' : <>The most you can give and still meet it is <b>{pc(best)} of the unpaid {fin} ({money(best * F)})</b>.{' '}
        <button type="button" className="btn s" onClick={() => { setDiscMode('pct'); setDiscTxt((Math.floor(best * 1000) / 10).toFixed(1)); }}>Use it</button></>}
    </div>
    <div className="f2" style={{ marginTop: 12 }}>
      <div><label>Broker upfront commission</label><div className="row" style={{ gap: 6 }}><input value={upTxt} onChange={(e) => setUpTxt(e.target.value)} inputMode="decimal" style={{ width: 120 }} />
        <select value={upMode} onChange={(e) => setUpMode(e.target.value)} style={{ width: 'auto' }}><option value="pct">% of each draw</option><option value="amt">$ total</option></select></div>
        <div className="sub small">{broker ? `This deal's broker: ${broker.name}, ${pc(broker.up, 2)} upfront.` : 'No broker on this deal. Type a commission to see its effect, or add the broker under Broker & syndication.'} Counted as cash out of pocket.{synd ? ' Syndicators who share commissions carry their part.' : ''}</div></div>
      <div><label>Broker trailing commission % of collections</label><input value={trTxt} onChange={(e) => setTrTxt(e.target.value)} inputMode="decimal" style={{ width: 120 }} />
        <div className="sub small">A discount lowers what's collected, so it lowers trailing commission too.</div></div>
    </div>
    <form action={save} className="row" style={{ gap: 8, alignItems: 'end', marginTop: 12 }}><input type="hidden" name="account_id" value={accountId} />
      <div><label>Minimum multiple</label><input name="min_multiple" value={t.minMultiple} onChange={(e) => setT({ ...t, minMultiple: num(e.target.value) })} inputMode="decimal" style={{ width: 100 }} /></div>
      <div><label>Minimum annualized %</label><input name="min_annual" value={+(t.minAnnual * 100).toFixed(2)} onChange={(e) => setT({ ...t, minAnnual: num(e.target.value) / 100 })} inputMode="decimal" style={{ width: 100 }} /></div>
      {canSave ? <button className="btn">Save as our minimum return</button> : <span className="sub small">Try other targets here; only the owner can change the saved minimum.</span>}
    </form>
  </div>);
}

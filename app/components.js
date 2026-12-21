import { T, PER, freqOf } from '@/lib/engine.mjs';
import { money, fdate, pct } from '@/lib/fmt';
import { factorFromRate } from '@/lib/rates';

export const Kpi = ({ l, v, s, hero }) => (
  <div className={'card kpi' + (hero ? ' hero' : '')}><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>
);

export const StatusTag = ({ s }) => {
  const cls = { cleared: 'ok', pending: 'b', returned: 'bad', reversed: '', 'Paid in full': 'ok', Active: 'b' }[s] || '';
  return <span className={'tag ' + cls}>{s}</span>;
};

// Per-draw table. Customers see the same columns, minus the rate.
export function DrawTable({ a, c, staff, actions }) {
  if (!a.draws.length) return <div className="empty">No draws yet.</div>;
  const showRate = staff || a.mode === 'mca';
  const rateHead = staff ? 'Rate / factor' : 'Factor rate';
  const rateCell = (d) => { if (d.factor > 0 && d.payAmt > 0) return staff ? <>factor {d.factor.toFixed(4)}<div className="sub small">{a.product === 'mca' ? 'MCA' : 'fixed factor'}</div></> : d.factor.toFixed(4); const f = factorFromRate(d.rate, d.term, PER[freqOf(a)]).toFixed(4); return staff ? <>{pct(d.rate)}<div className="sub small">factor {f}</div></> : f; };
  const tot = (k) => a.draws.reduce((s, d) => s + (c.perDraw[d.id][k] || 0), 0);
  const M = a.product === 'mca';   // MCA: collected and RTR only; the purchase price / discount split is for the books
  return (
    <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr>
      <th>{M ? 'Advance' : T(a, 'draw')}</th><th>Date</th><th className="num">{M ? 'Purchase price' : T(a, 'drawAmt')}</th><th className="num">{M ? 'Fee' : 'Draw fee'}</th><th className="num">{T(a, 'netFunded')}</th>
      {showRate && <th className="num">{rateHead}</th>}<th className="num">{T(a, 'weekly')}</th><th className="num">{T(a, 'totalRepay')}</th>
      {M ? <th className="num">Collected</th> : <><th className="num">{T(a, 'principal')} paid</th><th className="num">{T(a, 'outstanding')}</th></>}<th className="num">{T(a, 'rtr')}</th>
      <th className="num">{T(a, 'payoff')}</th><th>Status</th>{staff && <th />}
    </tr></thead><tbody>
      {a.draws.map((d, i) => { const p = c.perDraw[d.id]; return (
        <tr key={d.id} className={p.status === 'Paid in full' ? 'paid' : ''}>
          <td>#{i + 1}</td><td>{fdate(d.date)}</td><td className="num">{money(d.amount)}</td><td className="num">{money(p.fee + p.orig)}</td>
          <td className="num">{money(p.net)}</td>{showRate && <td className="num">{rateCell(d)}</td>}<td className="num">{money(p.curPmt || p.pmt)}</td>
          <td className="num">{money(p.total)}</td>{M ? <td className="num">{money(p.total - p.remaining)}</td> : <><td className="num">{money(p.prinPaid)}</td><td className="num">{money(p.out)}</td></>}
          <td className="num">{money(p.remaining)}</td><td className="num">{money(p.payoff)}</td><td><StatusTag s={p.status} /></td>
          {staff && <td>{actions?.(d)}</td>}
        </tr>); })}
      <tr className="tot"><td colSpan={2}>Total</td><td className="num">{money(tot('amount') || a.draws.reduce((s, d) => s + d.amount, 0))}</td>
        <td className="num">{money(tot('fee') + tot('orig'))}</td><td className="num">{money(tot('net'))}</td>{showRate && <td />}
        <td className="num">{money(c.weeklyNow)}</td><td className="num">{money(tot('total'))}</td>{M ? <td className="num">{money(tot('total') - tot('remaining'))}</td> : <><td className="num">{money(tot('prinPaid'))}</td>
        <td className="num">{money(c.outstanding)}</td></>}<td className="num">{money(tot('remaining'))}</td><td className="num">{money(c.payoff)}</td><td />{staff && <td />}</tr>
    </tbody></table></div>
  );
}

// How each payment was applied.
export function split(c, pid) {
  const al = c.alloc[pid] || [], S = (k) => al.filter((x) => x.k === k).reduce((s, x) => s + x.amt, 0);
  return { prin: S('prin'), int: S('int'), fee: S('fee'), credit: S('credit') };
}

export function PaymentTable({ a, c, staff, actions, feeActions }) {
  if (!a.payments.length && !(a.product === 'mca' && c.fees.length)) return <div className="empty">No {T(a, 'payments').toLowerCase()} yet.</div>;
  const rows = [...a.payments].filter((p) => staff || p.status !== 'reversed').sort((x, y) => (x.date < y.date ? 1 : -1));
  const off = (p) => p.status === 'returned' || p.status === 'reversed';
  const M = a.product === 'mca';
  // MCA: fees sit in the remittance list. A bounce fee goes right under the bounced remittance; a fee collected by a remittance shows under it.
  const feeOf = Object.fromEntries(c.fees.map((f) => [f.id, f]));
  const feeLeft = (f) => Math.max(0, f.amount - f.paid - (f.pend || 0));
  const feeTag = (f) => f.paid >= f.amount - 0.004 ? <span className="tag ok">Fee paid</span> : feeLeft(f) <= 0.004 ? <span className="tag">Fee being collected (pending)</span> : <span className="tag warn">Fee unpaid {money(feeLeft(f))}</span>;
  const loose = M ? c.fees.filter((f) => !String(f.id).startsWith('nsf')) : [];
  const allRows = M ? [...rows.map((p) => ({ p, date: p.date })), ...loose.map((f) => ({ f, date: f.date }))].sort((x, y) => (x.date < y.date ? 1 : -1)) : rows.map((p) => ({ p }));
  const sub = { fontSize: 12, color: 'var(--mute)' };
  const cols = 4 + (staff ? 2 : 0);
  return (
    <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr>
      <th>Date</th><th>Type</th><th className="num">Amount</th>{!M && <><th className="num">{T(a, 'principal')}</th><th className="num">{T(a, 'finance')}</th></>}
      {!M && <><th className="num">Fees</th><th>Applied to</th></>}<th>Status</th>{staff && <th>Reference</th>}{staff && <th />}
    </tr></thead><tbody>
      {allRows.map(({ p, f }) => { if (f) return (
        <tr key={f.id} style={sub}><td>{fdate(f.date)}</td><td>Fee · {f.desc}</td><td className="num">{money(f.amount)}</td>
          <td>{feeTag(f)}</td>{staff && <td />}{staff && <td className="nw">{feeActions?.(f)}</td>}</tr>);
        const s = split(c, p.id); const nsf = M && p.status === 'returned' ? feeOf['nsf' + p.id] : null; const feePaid = M && !off(p) ? s.fee : 0;
        return [(
        <tr key={p.id} style={p.status === 'reversed' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>
          <td>{fdate(p.date)}</td><td>{p.method === 'Discount' ? 'Discount credit (no cash)' : `${p.kind === 'paydown' ? T(a, 'paydown') : T(a, 'payment')} · ${p.method}`}</td><td className="num">{money(p.amount)}</td>
          {!M && <><td className="num">{off(p) ? '—' : money(s.prin)}</td><td className="num">{off(p) ? '—' : money(s.int)}</td></>}
          {!M && <><td className="num">{off(p) ? '—' : money(s.fee)}</td><td>{off(p) ? '' : <Applied a={a} al={c.alloc[p.id] || []} />}</td></>}
          <td style={{ textDecoration: 'none' }}><StatusTag s={p.status} />{p.retCode && <span className="small sub"> {p.retCode}</span>}
            {p.status === 'reversed' && staff && <div className="small sub">on {fdate(p.reversedOn)}{p.reversedReason ? ` · ${p.reversedReason}` : ''}</div>}
            {p.corrects && staff && <div className="small sub">correction, posted {fdate(p.postedOn)}</div>}</td>
          {staff && <td className="small">{p.ref || p.trace || ''}</td>}{staff && <td className="nw">{actions?.(p)}</td>}
        </tr>),
        nsf && <tr key={p.id + 'f'} style={sub}><td /><td>↳ Fee · {nsf.desc}</td><td className="num">{money(nsf.amount)}</td>
          <td colSpan={cols - 3}>{feeTag(nsf)}</td></tr>,
        ...(feePaid > 0.004 ? (c.alloc[p.id] || []).filter((x) => x.k === 'fee').map((x, i) => <tr key={p.id + 'p' + i} style={sub}><td /><td>↳ Fee taken from this remittance · {x.label}</td><td className="num">{money(x.amt)}</td><td colSpan={cols - 3}>Fee{p.status === 'pending' ? ' (pending)' : ''}</td></tr>) : [])]; })}
    </tbody>{(() => { const ok = rows.filter((p) => !off(p) && p.method !== 'Discount'), sp = ok.map((p) => split(c, p.id)), sum = (f) => sp.reduce((t, x) => t + f(x), 0), ret = rows.length - ok.length;
      return <tfoot><tr style={{ fontWeight: 600, borderTop: '2px solid var(--line)' }}><td>Total</td><td className="small sub">{ok.length} {ok.length === 1 ? 'payment' : 'payments'}{ret ? `, ${ret} returned or reversed not counted` : ''}</td>
        <td className="num">{money(ok.reduce((t, p) => t + p.amount, 0))}</td>{!M && <><td className="num">{money(sum((x) => x.prin))}</td><td className="num">{money(sum((x) => x.int))}</td></>}
        {!M && <><td className="num">{money(sum((x) => x.fee))}</td><td /></>}<td className="small sub">{ok.some((p) => p.status === 'pending') ? 'incl. pending' : ''}</td>{staff && <td />}{staff && <td />}</tr></tfoot>; })()}</table></div>
  );
}

const drawNo = (a, id) => a.draws.findIndex((d) => d.id === id) + 1;
// One payment, split by draw: principal and interest applied to each (and which scheduled payment it covered).
function Applied({ a, al }) {
  const by = {}; let fee = 0, credit = 0;
  for (const x of al) { if (x.k === 'fee') fee += x.amt; else if (x.k === 'credit') credit += x.amt;
    else if (x.drawId) { const o = (by[x.drawId] ||= { prin: 0, int: 0, ns: new Set() }); o[x.k === 'prin' ? 'prin' : 'int'] += x.amt; o.ns.add(x.n === 'paydown' ? 'paydown' : '#' + x.n); } }
  const ids = Object.keys(by).sort((p, q) => drawNo(a, p) - drawNo(a, q));
  if (!ids.length && !fee && !credit) return null;
  return <details className="fold small"><summary>{ids.length ? `${ids.length} ${ids.length === 1 ? T(a, 'draw').toLowerCase() : T(a, 'draw').toLowerCase() + 's'}` : 'fees'}</summary>
    <table className="tight" style={{ marginTop: 4 }}><thead><tr><th>{T(a, 'draw')}</th><th className="num">{T(a, 'principal')}</th><th className="num">{T(a, 'finance')}</th><th>Covers</th></tr></thead><tbody>
      {ids.map((id) => <tr key={id}><td>#{drawNo(a, id)}</td><td className="num">{money(by[id].prin)}</td><td className="num">{money(by[id].int)}</td><td className="sub">{[...by[id].ns].join(', ')}</td></tr>)}
      {fee > 0.004 && <tr><td>Fees</td><td colSpan={3} className="num">{money(fee)}</td></tr>}
      {credit > 0.004 && <tr><td>Credit</td><td colSpan={3} className="num">{money(credit)}</td></tr>}</tbody></table></details>;
}

// Ledger by draw: every payment applied to the draw, with the balances left after it.
export function DrawLedger({ a, c }) {
  const pays = [...a.payments].filter((p) => p.status !== 'returned' && p.status !== 'reversed').sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
  return a.draws.map((d, i) => {
    const pd = c.perDraw[d.id]; let prin = 0, int = 0; const rows = [];
    for (const p of pays) { const al = (c.alloc[p.id] || []).filter((x) => x.drawId === d.id); if (!al.length) continue;
      const pp = al.filter((x) => x.k === 'prin').reduce((t, x) => t + x.amt, 0), ii = al.filter((x) => x.k === 'int').reduce((t, x) => t + x.amt, 0);
      prin += pp; int += ii; rows.push({ p, pp, ii, out: d.amount - prin, rtr: pd.total - prin - int }); }
    return <div key={d.id} style={{ marginTop: i ? 16 : 0 }}><b>{T(a, 'draw')} #{i + 1}</b> <span className="sub small">{fdate(d.date)} · {money(d.amount)} · {T(a, 'totalRepay').toLowerCase()} {money(pd.total)}</span>
      {rows.length && a.product === 'mca' ? <div style={{ overflowX: 'auto' }}><table className="tight" style={{ marginTop: 4 }}><thead><tr><th>Date</th><th>Type</th><th className="num">Collected</th><th className="num">RTR left</th><th /></tr></thead><tbody>
        {rows.map(({ p, pp, ii, rtr }) => <tr key={p.id}><td>{fdate(p.date)}</td><td>{p.method === 'Discount' ? 'Discount credit' : p.kind === 'paydown' ? T(a, 'paydown') : T(a, 'payment')}</td><td className="num">{money(pp + ii)}</td>
          <td className="num">{money(rtr)}</td><td>{p.status === 'pending' ? <StatusTag s="pending" /> : ''}</td></tr>)}</tbody>
        <tfoot><tr style={{ fontWeight: 600 }}><td>Total</td><td /><td className="num">{money(prin + int)}</td><td /><td /></tr></tfoot></table></div>
      : rows.length ? <div style={{ overflowX: 'auto' }}><table className="tight" style={{ marginTop: 4 }}><thead><tr><th>Date</th><th>Type</th><th className="num">{T(a, 'principal')} applied</th><th className="num">{T(a, 'finance')} applied</th>
        <th className="num">{T(a, 'principal')} left</th><th className="num">{a.mode === 'mca' ? 'RTR' : 'Full balance'} left</th><th /></tr></thead><tbody>
        {rows.map(({ p, pp, ii, out, rtr }) => <tr key={p.id}><td>{fdate(p.date)}</td><td>{p.method === 'Discount' ? 'Discount credit' : p.kind === 'paydown' ? T(a, 'paydown') : T(a, 'payment')}</td><td className="num">{money(pp)}</td><td className="num">{money(ii)}</td>
          <td className="num">{money(out)}</td><td className="num">{money(rtr)}</td><td>{p.status === 'pending' ? <StatusTag s="pending" /> : ''}</td></tr>)}</tbody>
        <tfoot><tr style={{ fontWeight: 600 }}><td>Total</td><td /><td className="num">{money(prin)}</td><td className="num">{money(int)}</td><td /><td /><td /></tr></tfoot></table></div>
        : <div className="sub small">No {T(a, 'payments').toLowerCase()} applied yet.</div>}</div>;
  });
}

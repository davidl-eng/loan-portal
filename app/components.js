import { T, PER, freqOf } from '@/lib/engine.mjs';
import { money, fdate, pct } from '@/lib/fmt';
import { factorFromRate } from '@/lib/rates';

export const Kpi = ({ l, v, s, hero }) => (
  <div className={'card kpi' + (hero ? ' hero' : '')}><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>
);

export const StatusTag = ({ s }) => {
  const cls = { cleared: 'ok', pending: 'b', returned: 'bad', 'Paid in full': 'ok', Active: 'b' }[s] || '';
  return <span className={'tag ' + cls}>{s}</span>;
};

// Per-draw table. Customers see the same columns, minus the rate.
export function DrawTable({ a, c, staff, actions }) {
  if (!a.draws.length) return <div className="empty">No draws yet.</div>;
  const showRate = staff || a.mode === 'mca';
  const rateHead = staff ? 'Rate / factor' : 'Factor rate';
  const rateCell = (d) => { const f = factorFromRate(d.rate, d.term, PER[freqOf(a)]).toFixed(4); return staff ? <>{pct(d.rate)}<div className="sub small">factor {f}</div></> : f; };
  const tot = (k) => a.draws.reduce((s, d) => s + (c.perDraw[d.id][k] || 0), 0);
  return (
    <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr>
      <th>{T(a, 'draw')}</th><th>Date</th><th className="num">{T(a, 'drawAmt')}</th><th className="num">Draw fee</th><th className="num">{T(a, 'netFunded')}</th>
      {showRate && <th className="num">{rateHead}</th>}<th className="num">{T(a, 'weekly')}</th><th className="num">{T(a, 'totalRepay')}</th>
      <th className="num">{T(a, 'principal')} paid</th><th className="num">{T(a, 'outstanding')}</th><th className="num">{T(a, 'rtr')}</th>
      <th className="num">{T(a, 'payoff')}</th><th>Status</th>{staff && <th />}
    </tr></thead><tbody>
      {a.draws.map((d, i) => { const p = c.perDraw[d.id]; return (
        <tr key={d.id} className={p.status === 'Paid in full' ? 'paid' : ''}>
          <td>#{i + 1}</td><td>{fdate(d.date)}</td><td className="num">{money(d.amount)}</td><td className="num">{money(p.fee + p.orig)}</td>
          <td className="num">{money(p.net)}</td>{showRate && <td className="num">{rateCell(d)}</td>}<td className="num">{money(p.curPmt || p.pmt)}</td>
          <td className="num">{money(p.total)}</td><td className="num">{money(p.prinPaid)}</td><td className="num">{money(p.out)}</td>
          <td className="num">{money(p.remaining)}</td><td className="num">{money(p.payoff)}</td><td><StatusTag s={p.status} /></td>
          {staff && <td>{actions?.(d)}</td>}
        </tr>); })}
      <tr className="tot"><td colSpan={2}>Total</td><td className="num">{money(tot('amount') || a.draws.reduce((s, d) => s + d.amount, 0))}</td>
        <td className="num">{money(tot('fee') + tot('orig'))}</td><td className="num">{money(tot('net'))}</td>{showRate && <td />}
        <td className="num">{money(c.weeklyNow)}</td><td className="num">{money(tot('total'))}</td><td className="num">{money(tot('prinPaid'))}</td>
        <td className="num">{money(c.outstanding)}</td><td className="num">{money(tot('remaining'))}</td><td className="num">{money(c.payoff)}</td><td />{staff && <td />}</tr>
    </tbody></table></div>
  );
}

// How each payment was applied.
export function split(c, pid) {
  const al = c.alloc[pid] || [], S = (k) => al.filter((x) => x.k === k).reduce((s, x) => s + x.amt, 0);
  return { prin: S('prin'), int: S('int'), fee: S('fee'), credit: S('credit') };
}

export function PaymentTable({ a, c, staff, actions }) {
  if (!a.payments.length) return <div className="empty">No {T(a, 'payments').toLowerCase()} yet.</div>;
  const rows = [...a.payments].sort((x, y) => (x.date < y.date ? 1 : -1));
  return (
    <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr>
      <th>Date</th><th>Type</th><th className="num">Amount</th><th className="num">{T(a, 'principal')}</th><th className="num">{T(a, 'finance')}</th>
      <th className="num">Fees</th><th>Status</th>{staff && <th>Reference</th>}{staff && <th />}
    </tr></thead><tbody>
      {rows.map((p) => { const s = split(c, p.id); return (
        <tr key={p.id}>
          <td>{fdate(p.date)}</td><td>{p.kind === 'paydown' ? T(a, 'paydown') : T(a, 'payment')} · {p.method}</td><td className="num">{money(p.amount)}</td>
          <td className="num">{p.status === 'returned' ? '—' : money(s.prin)}</td><td className="num">{p.status === 'returned' ? '—' : money(s.int)}</td>
          <td className="num">{p.status === 'returned' ? '—' : money(s.fee)}</td>
          <td><StatusTag s={p.status} />{p.retCode && <span className="small sub"> {p.retCode}</span>}</td>
          {staff && <td className="small">{p.ref || p.trace || ''}</td>}{staff && <td className="nw">{actions?.(p)}</td>}
        </tr>); })}
    </tbody>{(() => { const ok = rows.filter((p) => p.status !== 'returned'), sp = ok.map((p) => split(c, p.id)), sum = (f) => sp.reduce((t, x) => t + f(x), 0), ret = rows.length - ok.length;
      return <tfoot><tr style={{ fontWeight: 600, borderTop: '2px solid var(--line)' }}><td>Total</td><td className="small sub">{ok.length} {ok.length === 1 ? 'payment' : 'payments'}{ret ? `, ${ret} returned not counted` : ''}</td>
        <td className="num">{money(ok.reduce((t, p) => t + p.amount, 0))}</td><td className="num">{money(sum((x) => x.prin))}</td><td className="num">{money(sum((x) => x.int))}</td><td className="num">{money(sum((x) => x.fee))}</td>
        <td className="small sub">{ok.some((p) => p.status === 'pending') ? 'incl. pending' : ''}</td>{staff && <td />}{staff && <td />}</tr></tfoot>; })()}</table></div>
  );
}

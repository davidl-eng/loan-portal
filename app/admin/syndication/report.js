import Link from 'next/link';
import { money, fdate } from '@/lib/fmt';
import { r2 } from '@/lib/engine.mjs';
import { ExcelButton } from '../accounting/client';

// Same layout as the MCA Suite syndication dashboard: pick an investor and a period (by funded date), then one row per
// deal (per draw on a line of credit) with advance, share, target, collected, withdrawn and balance.
const iso = (d) => d.toISOString().slice(0, 10);
function range(q, today) {
  const t = new Date(today + 'T12:00:00Z'), y = t.getUTCFullYear(), m = t.getUTCMonth();
  if (q.per === 'mtd') return [iso(new Date(Date.UTC(y, m, 1))), today];
  if (q.per === 'prior') return [iso(new Date(Date.UTC(y, m - 1, 1))), iso(new Date(Date.UTC(y, m, 0)))];
  if (q.per === 'ytd') return [`${y}-01-01`, today];
  const ok = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
  if (ok(q.from) || ok(q.to)) return [ok(q.from) ? q.from : '0000-01-01', ok(q.to) ? q.to : '9999-12-31'];
  return null;
}

export default function SyndReport({ q, list, rows, draws, synds, payouts, brandName, today, P }) {
  const inv = q.inv || '';
  const R = range(q, today);
  const drawNo = {}; for (const { a } of list) [...a.draws].sort((x, y) => (x.date < y.date ? -1 : 1)).forEach((d, i) => { drawNo[d.id] = i + 1; });
  // what each syndicator has been paid on each draw = that draw's cumulative net in their latest paid payout
  const paidOn = {};
  for (const po of [...payouts].filter((p) => p.status === 'paid').sort((x, y) => (x.week_ending < y.week_ending ? -1 : 1)))
    for (const l of po.lines || []) paidOn[`${po.syndicator_id}|${l.dealId}|${l.drawDate}`] = Number(l.net || 0);
  const acct = Object.fromEntries(list.map(({ a }) => [a.id, a]));
  const all = [
    ...rows.map((r) => ({ inv: r.syndicatorId, investor: r.syndicator, accountId: r.accountId, company: acct[r.accountId]?.legalName || r.name, deal: r.dealId, drawId: r.drawId, date: r.drawDate, adv: r.drawAmt,
      pct: r.share, synd: r.funded, target: r.rtrShare, coll: r.gross, net: r.net, withdrawn: paidOn[`${r.syndicatorId}|${r.dealId}|${r.drawDate}`] || 0 })),
    ...draws.filter((x) => x.ours > 0.000001).map((x) => { const coll = r2(x.collected * x.ours);
      return { inv: 'lender', investor: `${brandName(x.a.brand)} (lender)`, accountId: x.a.id, company: x.a.legalName || x.a.name, deal: x.a.dealId, drawId: x.d.id, date: x.d.date, adv: x.d.amount,
        pct: x.ours, synd: r2(x.d.amount * x.ours), target: r2(x.rtr * x.ours), coll, net: coll, withdrawn: 0 }; }),
  ].filter((r) => (!inv || r.inv === inv) && (!R || (r.date >= R[0] && r.date <= R[1])))
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.investor.localeCompare(y.investor)));
  for (const r of all) r.balance = r2(r.net - r.withdrawn);
  const T = (k) => r2(all.reduce((s, r) => s + r[k], 0));
  const advanced = r2([...new Map(all.map((r) => [r.drawId, r.adv])).values()].reduce((s, v) => s + v, 0));
  const keep = { tab: 'report', ...(P ? { p: P } : {}), ...(inv ? { inv } : {}) };
  const href = (per) => `/admin/syndication?${new URLSearchParams({ ...keep, ...(per ? { per } : {}) })}`;
  const on = (per) => (per ? q.per === per : !q.per && !q.from && !q.to);
  const label = (r) => (drawNo[r.drawId] && list.find((x) => x.a.id === r.accountId)?.a.product !== 'mca' ? `${r.deal} · Draw #${drawNo[r.drawId]}` : r.deal);
  const xl = [{ sheet: 'Syndication', data: [['Company Name', 'Deal Name', 'Funded Date', 'Adv Amount', 'Investor', 'Synd %', 'Synd $', 'Target Coll', 'Running Coll', 'Withdrawals', 'Balance'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...all.map((r) => [r.company, label(r), fdate(r.date), r.adv, r.investor, r.pct, r.synd, r.target, r.coll, r.withdrawn, r.balance].map((v, i) => ({ value: v, ...(i === 5 ? { format: '0.00%' } : typeof v === 'number' ? { format: '#,##0.00' } : {}) })))] }];
  const box = (l, v) => <div className="card kpi"><div className="l">{l}</div><div className="v" style={{ fontSize: 18 }}>{v}</div></div>;
  return (<div style={{ marginTop: 14 }}>
    <form className="card row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
      <input type="hidden" name="tab" value="report" />{P && <input type="hidden" name="p" value={P} />}
      <div><label>Investor</label><select name="inv" defaultValue={inv}><option value="">All investors</option><option value="lender">Our own share (lender)</option>
        {synds.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div className="seg" style={{ marginLeft: 0 }}>{[['mtd', 'MTD'], ['prior', 'Prior month'], ['ytd', 'YTD'], [null, 'All']].map(([k, l]) => <Link key={l} href={href(k)} className={on(k) ? 'on' : ''}>{l}</Link>)}</div>
      <div><label>From</label><input type="date" name="from" defaultValue={q.from || ''} /></div><div><label>To</label><input type="date" name="to" defaultValue={q.to || ''} /></div>
      <button className="btn p">Submit</button><span className="sp" /><ExcelButton name="Syndication report" sheets={xl} />
    </form>
    <div className="grid g6" style={{ marginTop: 12 }}>{box('Total advanced', money(advanced))}{box('Total syndicated', money(r2(all.filter((r) => r.inv !== 'lender').reduce((t, r) => t + r.synd, 0))))}{box('Total target', money(T('target')))}
      {box('Total collected', money(T('coll')))}{box('Total withdrawn', money(T('withdrawn')))}{box('Total balance', money(T('balance')))}</div>
    <div className="card" style={{ marginTop: 12, overflowX: 'auto' }}>{!all.length ? <p className="sub">No deals for this investor and period.</p> :
      <table className="tight"><thead><tr><th>Company Name</th><th>Deal Name</th><th>Funded Date</th><th className="num">Adv Amount</th><th>Investor</th><th className="num">Synd %</th><th className="num">Synd $</th>
        <th className="num">Target Coll</th><th className="num">Running Coll</th><th className="num">Withdrawals</th><th className="num">Balance</th></tr></thead>
        <tbody>{all.map((r, i) => <tr key={i}><td>{r.company}</td><td className="nw"><Link href={`/admin/accounts/${r.accountId}`}>{label(r)}</Link></td><td className="nw">{fdate(r.date)}</td><td className="num">{money(r.adv)}</td>
          <td>{r.inv === 'lender' ? r.investor : <Link href={`/admin/syndication/partner?kind=syndicator&id=${r.inv}`}>{r.investor}</Link>}</td><td className="num">{(r.pct * 100).toFixed(4)}</td><td className="num">{money(r.synd)}</td>
          <td className="num">{money(r.target)}</td><td className="num">{money(r.coll)}</td><td className="num">{money(r.withdrawn)}</td><td className="num">{money(r.balance)}</td></tr>)}</tbody></table>}
      <p className="sub small" style={{ marginTop: 8 }}>Period filters by funded date. Target Coll is the investor's share of the payback (RTR); Running Coll is their share collected so far; Withdrawals is what they've been paid out; Balance is what they've collected after servicing fee and trailing commission, less what's been paid out.</p></div>
  </div>);
}

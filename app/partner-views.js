import { money, fdate, todayNY } from '@/lib/fmt';
import { syndicationRows, totalsBy, brokerLedger } from '@/lib/syndication.mjs';
import { ExcelButton } from '@/app/admin/accounting/client';

// What a syndicator or broker sees. Used by their own login (data limited by the database to their deals)
// and by an owner previewing them (data filtered here to the one picked).
const pc = (x) => (Number(x) * 100).toFixed(2).replace(/\.00$/, '') + '%';
const Kpi = ({ l, v, s }) => <div className="card kpi"><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>;
const D = (iso) => (iso ? fdate(iso) : '—');
const dealStatus = (c, pd) => (pd.remaining <= 0.004 ? <span className="tag ok">Paid off</span> : c.pastDue > 0.004 ? <span className="tag bad">Past due</span> : <span className="tag ok">Current</span>);

export async function loadPartner(sb, kind, id) {
  const { loadAll } = await import('@/lib/data');
  const [list, { data: parts }, { data: brokers }, { data: synd }, { data: payouts }, { data: contribs }, { data: floats }, { data: bpays }] = await Promise.all([
    loadAll(sb), kind === 'syndicator' ? sb.from('participations').select('*').eq('syndicator_id', id) : Promise.resolve({ data: [] }), sb.from('brokers').select('*'),
    kind === 'syndicator' ? sb.from('syndicators').select('*').eq('id', id) : Promise.resolve({ data: [] }),
    kind === 'syndicator' ? sb.from('payouts').select('*').eq('syndicator_id', id).eq('status', 'paid').order('week_ending', { ascending: false }) : Promise.resolve({ data: [] }),
    kind === 'syndicator' ? sb.from('contribution_payments').select('*').eq('syndicator_id', id).order('pay_date', { ascending: false }) : Promise.resolve({ data: [] }),
    kind === 'syndicator' ? sb.from('float_fees').select('*').eq('syndicator_id', id).eq('status', 'approved') : Promise.resolve({ data: [] }),
    kind === 'broker' ? sb.from('broker_payments').select('*').eq('broker_id', id).in('status', ['done', 'approved']) : Promise.resolve({ data: [] })]);
  const mine = kind === 'syndicator' ? list.filter(({ a }) => (parts || []).some((p) => p.account_id === a.id)) : list.filter(({ a }) => (a.brokers || []).some((x) => x.brokerId === id));
  return { list: mine, parts: parts || [], brokers: brokers || [], synd: synd?.[0], payouts: payouts || [], contribs: contribs || [], floats: floats || [], bpays: bpays || [] };
}

export function SyndicatorView({ data }) {
  const { list, parts, brokers, synd, payouts, contribs, floats } = data;
  if (!synd) return <div className="card empty">No syndicator record found.</div>;
  const { rows } = syndicationRows(list, parts, [synd], brokers);
  const t = totalsBy(rows, 'syndicatorId')[synd.id] || { contribution: 0, outstanding: 0, gross: 0, net: 0, fee: 0, trailing: 0, commShare: 0 };
  const paid = payouts.reduce((s, p) => s + Number(p.net), 0), held = payouts.reduce((s, p) => s + Number(p.withheld), 0), recd = contribs.reduce((s, c) => s + Number(c.amount), 0);
  const due = Math.max(0, Math.round((t.contribution - recd - held) * 100) / 100);
  const byId = Object.fromEntries(list.map((x) => [x.a.id, x]));
  const xl = [{ sheet: 'My deals', data: [['Deal', 'Business', 'Draw date', 'Draw', 'Share', 'Funded', 'Commission share', 'Contribution', 'RTR share', 'RTR outstanding', 'Collected', 'Servicing fee', 'Broker trailing', 'Net'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...rows.map((r) => [r.dealId, r.name, D(r.drawDate), r.drawAmt, r.share, r.funded, r.commShare, r.contribution, r.rtrShare, r.outstanding, r.gross, r.fee, r.trailing, r.net].map((v, i) => ({ value: v, ...(i === 4 ? { format: '0.00%' } : typeof v === 'number' ? { format: '$#,##0.00' } : {}) })))] }];
  return (<>
    <div className="row"><div><h1>{synd.name}</h1><div className="sub">Your participations, as of {D(todayNY())}</div></div><span className="sp" /><ExcelButton name="My syndication statement" sheets={xl} label="Statement to Excel" /></div>
    <div className="grid g6" style={{ marginTop: 16 }}>
      <Kpi l="Capital funded" v={money(t.contribution)} s={`${rows.length} draw${rows.length === 1 ? '' : 's'}${t.commShare ? `, incl. ${money(t.commShare)} commission` : ''}`} />
      <Kpi l="RTR outstanding" v={money(t.outstanding)} />
      <Kpi l="Collected (your share)" v={money(t.gross)} s={`${money(t.fee + t.trailing)} fees`} />
      <Kpi l="Paid to you" v={money(paid)} s={payouts[0] ? `last ${D(payouts[0].paid_date)}` : 'no payouts yet'} />
      <Kpi l="Cash on cash" v={t.contribution ? ((paid + held) / t.contribution).toFixed(2) + '×' : '—'} />
    </div>
    {due > 0 && <div className="card" style={{ marginTop: 14, borderColor: '#f5c26b', background: '#fef4e6' }}><b>{money(due)} in contributions is still owed.</b> Until it's received it is held back from your weekly payouts.
      {floats.length > 0 && <> Float fees charged: {money(floats.reduce((s, f) => s + Number(f.amount), 0))}.</>}</div>}
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}><h2>Deals</h2><table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Deal</th><th>Draw</th><th className="num">Share</th><th className="num">Funded</th><th className="num">RTR share</th><th className="num">RTR outstanding</th><th className="num">Collected</th><th className="num">Net to you</th><th>Status</th></tr></thead><tbody>
      {rows.map((r) => { const x = byId[r.accountId]; return <tr key={r.drawId}><td><span className="mono">{r.dealId}</span> {r.name}</td><td>{D(r.drawDate)} · {money(r.drawAmt)}</td><td className="num">{pc(r.share)}</td><td className="num">{money(r.contribution)}</td>
        <td className="num">{money(r.rtrShare)}</td><td className="num">{money(r.outstanding)}</td><td className="num">{money(r.gross)}</td><td className="num">{money(r.net)}</td><td>{dealStatus(x.c, x.c.perDraw[r.drawId])}</td></tr>; })}
      {!rows.length && <tr><td colSpan={9} className="empty">No participations yet.</td></tr>}</tbody></table></div>
    <div className="grid g2" style={{ marginTop: 14 }}>
      <div className="card"><h3>Payouts</h3><table className="tight"><thead><tr><th>Week ending</th><th>Paid</th><th className="num">Held for contribution</th><th className="num">Float fee</th><th className="num">Amount</th></tr></thead><tbody>
        {payouts.map((p) => <tr key={p.id}><td>{D(p.week_ending)}</td><td>{D(p.paid_date)}</td><td className="num">{money(Number(p.withheld))}</td><td className="num">{money(Number(p.float_fee))}</td><td className="num"><b>{money(Number(p.net))}</b></td></tr>)}
        {!payouts.length && <tr><td colSpan={5} className="empty">No payouts yet.</td></tr>}</tbody></table></div>
      <div className="card"><h3>Contributions sent</h3><table className="tight"><tbody>{contribs.map((c) => <tr key={c.id}><td>{D(c.pay_date)}</td><td className="num">{money(Number(c.amount))}</td><td className="small">{c.ref}</td></tr>)}
        {!contribs.length && <tr><td className="empty">None recorded yet.</td></tr>}</tbody></table></div>
    </div>
  </>);
}

export function BrokerView({ data, broker }) {
  const { list, brokers, bpays } = data;
  const b = broker || brokers[0];
  if (!b) return <div className="card empty">No broker record found.</div>;
  const { draws } = syndicationRows(list, [], [], brokers);
  const L = brokerLedger(draws, bpays, b.id);
  const paidUp = L.rows.reduce((s, r) => s + r.paid, 0), earnedUp = L.rows.reduce((s, r) => s + r.comm, 0);
  const xl = [{ sheet: 'Commissions', data: [['Deal', 'Business', 'Draw date', 'Draw', 'Commission', 'Paid', 'Charged back', 'Due'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...L.rows.map((r) => [r.a.dealId, r.a.name, D(r.d.date), r.d.amount, r.comm, r.paid, r.chargedBack, r.due].map((v) => ({ value: v, ...(typeof v === 'number' ? { format: '$#,##0.00' } : {}) })))] }];
  return (<>
    <div className="row"><div><h1>{b.name}</h1><div className="sub">Your deals and commissions</div></div><span className="sp" /><ExcelButton name="Commission statement" sheets={xl} label="Statement to Excel" /></div>
    <div className="grid g6" style={{ marginTop: 16 }}>
      <Kpi l="Deals" v={list.length} /><Kpi l="Funded" v={money(L.rows.reduce((s, r) => s + r.d.amount, 0))} s="draws you're paid on" />
      <Kpi l="Upfront commission" v={money(earnedUp)} s={`${money(paidUp)} paid`} /><Kpi l="Trailing commission" v={money(L.trailingEarned)} s={`${money(L.trailingPaid)} paid`} />
      <Kpi l="Owed to you" v={money(Math.max(0, L.upfrontDue) + Math.max(0, L.trailingDue))} />
    </div>
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}><h2>Deals</h2><table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Deal</th><th className="num">Line</th><th className="num">Drawn</th><th>Next payment</th><th>Status</th></tr></thead><tbody>
      {list.map(({ a, c }) => <tr key={a.id}><td><span className="mono">{a.dealId}</span> {a.name}</td><td className="num">{money(a.limit)}</td><td className="num">{money(c.drawn)}</td><td>{c.nextDate ? `${money(c.nextAmt)} on ${D(c.nextDate)}` : '—'}</td>
        <td>{c.remaining <= 0.004 && c.drawn ? <span className="tag ok">Paid off</span> : c.pastDue > 0.004 ? <span className="tag bad">Past due</span> : <span className="tag ok">Current</span>}</td></tr>)}
      {!list.length && <tr><td colSpan={5} className="empty">No deals yet.</td></tr>}</tbody></table></div>
    <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}><h2>Commissions by draw</h2><table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Deal</th><th>Draw</th><th className="num">Commission</th><th className="num">Paid</th><th className="num">Charged back</th><th className="num">Due</th></tr></thead><tbody>
      {L.rows.map((r) => <tr key={r.d.id}><td><span className="mono">{r.a.dealId}</span> {r.a.name}</td><td>{D(r.d.date)} · {money(r.d.amount)}</td><td className="num">{money(r.comm)}</td><td className="num">{money(r.paid)}</td><td className="num">{r.chargedBack ? money(r.chargedBack) : '—'}</td><td className="num">{money(r.due)}</td></tr>)}
      {!L.rows.length && <tr><td colSpan={6} className="empty">No draws yet.</td></tr>}</tbody></table></div>
  </>);
}

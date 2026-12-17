import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staffOnly } from '../../../../guard';
import { loadOne } from '@/lib/data';
import { compute } from '@/lib/engine.mjs';
import { investorLedger } from '@/lib/syndication.mjs';
import { money, fdate, todayNY } from '@/lib/fmt';
import { ExcelButton } from '../../../../accounting/client';

export const dynamic = 'force-dynamic';
const pc = (x) => (Number(x) * 100).toFixed(4).replace(/\.?0+$/, '') + '%';

// One syndicator on one deal: the draws they're in, then every collection with their share, fee and trailing
// commission, payouts as withdrawals, and a running balance.
export default async function InvestorLedger({ params }) {
  const { id, sid } = await params;
  const { sb } = await staffOnly();
  const r = await loadOne(sb, id);
  if (!r) notFound();
  const { a, c } = r; const today = todayNY();
  const [{ data: synds }, { data: brokers }, { data: parts }, { data: payouts }] = await Promise.all([
    sb.from('syndicators').select('*'), sb.from('brokers').select('*'), sb.from('participations').select('*').eq('account_id', a.id),
    sb.from('payouts').select('*').eq('syndicator_id', sid).eq('status', 'paid')]);
  const s = (synds || []).find((x) => x.id === sid);
  if (!s) notFound();
  const B = Object.fromEntries((brokers || []).map((b) => [b.id, b]));
  const L = investorLedger(a, c, parts || [], s, B, payouts || [], (x) => compute(x, today));
  const others = [...new Set((parts || []).map((p) => p.syndicator_id))].filter((x) => x !== sid).map((x) => (synds || []).find((y) => y.id === x)).filter(Boolean);
  const T = L.totals, drawn = a.draws.reduce((t, d) => t + d.amount, 0), rtr = a.draws.reduce((t, d) => t + c.perDraw[d.id].total, 0);
  const xl = [
    { sheet: 'Transactions', data: [['Date', 'Description', 'Reference', 'Collected on deal', 'Investor amount', 'Fee', 'Trailing commission', 'Investor collection', 'Withdrawals', 'Balance'].map((v) => ({ value: v, fontWeight: 'bold' })),
      ...L.tx.map((t) => [fdate(t.date), t.what, t.ref, t.deal, t.gross, t.fee, t.trailing, t.net, t.withdrawal, t.balance].map((v) => ({ value: v, ...(typeof v === 'number' ? { format: '$#,##0.00' } : {}) })))] },
    { sheet: 'Draws', data: [['Draw', 'Date', 'Draw amount', 'Share', 'Funded', 'Payback', 'Collected', 'Outstanding'].map((v) => ({ value: v, fontWeight: 'bold' })),
      ...L.draws.map((d) => [`#${d.n}`, fdate(d.date), d.amount, d.share, d.funded, d.payback, d.collected, d.outstanding].map((v, i) => ({ value: v, ...(i === 3 ? { format: '0.0000%' } : typeof v === 'number' ? { format: '$#,##0.00' } : {}) })))] }];
  return (<>
    <Link className="back" href={`/admin/accounts/${a.id}#syndication`}>← {a.name}</Link>
    <div className="row"><div><h1>{s.name}</h1><div className="sub">{a.dealId} · {a.name} · {pc(T.pctOfLine)} of {money(drawn)} drawn · deal payback {money(rtr)}</div></div><span className="sp" />
      <ExcelButton name={`${s.name} - ${a.dealId}`} sheets={xl} /></div>
    {others.length > 0 && <div className="row small" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}><span className="sub">Other investors on this deal:</span>
      {others.map((o) => <Link key={o.id} href={`/admin/accounts/${a.id}/investor/${o.id}`}>{o.name}</Link>)}</div>}

    <div className="grid g6" style={{ marginTop: 16 }}>
      {[['Funded', money(T.funded)], ['Payback', money(T.payback)], ['Collected', money(T.gross)], ['Fees', money(T.fee) + ` (${pc(T.feePct)})`], ['Paid out', money(T.withdrawals)], ['Balance', money(T.balance)]]
        .map(([l, v]) => <div key={l} className="card kpi"><div className="l">{l}</div><div className="v">{v}</div></div>)}
    </div>

    <div className="card" style={{ marginTop: 16 }}><h2>Draws</h2>
      {L.draws.length === 0 ? <div className="empty">No share on any draw.</div> : <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Draw</th><th>Date</th><th className="num">Draw amount</th><th className="num">Share</th><th className="num">Funded</th><th className="num">Payback</th><th className="num">Collected</th><th className="num">Outstanding</th></tr></thead><tbody>
        {L.draws.map((d) => <tr key={d.id}><td>#{d.n}</td><td>{fdate(d.date)}</td><td className="num">{money(d.amount)}</td><td className="num">{pc(d.share)}</td><td className="num">{money(d.funded)}</td><td className="num">{money(d.payback)}</td><td className="num">{money(d.collected)}</td><td className="num">{money(d.outstanding)}</td></tr>)}
      </tbody></table></div>}</div>

    <div className="card" style={{ marginTop: 16 }}><h2>Transactions</h2>
      {L.tx.length === 0 ? <div className="empty">No cleared collections yet.</div> : <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Date</th><th>Description</th><th className="num">Collected on deal</th><th className="num">Investor amount</th><th className="num">Fee</th><th className="num">Trailing</th><th className="num">Investor collection</th><th className="num">Withdrawals</th><th className="num">Balance</th></tr></thead><tbody>
        {[...L.tx].reverse().map((t, i) => <tr key={i} style={t.gross < 0 ? { color: 'var(--bad, #b00)' } : undefined}><td>{fdate(t.date)}</td><td>{t.what}{t.ref && <span className="sub small"> {t.ref}</span>}</td>
          <td className="num">{t.deal ? money(t.deal) : ''}</td><td className="num">{t.gross ? money(t.gross) : ''}</td><td className="num">{t.gross ? money(t.fee) : ''}</td><td className="num">{t.gross ? money(t.trailing) : ''}</td>
          <td className="num">{t.gross ? money(t.net) : ''}</td><td className="num">{t.withdrawal ? money(t.withdrawal) : ''}</td><td className="num">{money(t.balance)}</td></tr>)}
      </tbody><tfoot><tr className="tot"><td>Total</td><td /><td className="num">{money(T.deal)}</td><td className="num">{money(T.gross)}</td><td className="num">{money(T.fee)}</td><td className="num">{money(T.trailing)}</td><td className="num">{money(T.net)}</td><td className="num">{money(T.withdrawals)}</td><td className="num">{money(T.balance)}</td></tr></tfoot></table></div>}
      <div className="sub small" style={{ marginTop: 6 }}>Newest first. Only cleared collections count. A payment that bounced after clearing shows again in red on its return date. Withdrawals are this deal&apos;s part of each paid weekly payout, before any withholding taken across all their deals.</div></div>
  </>);
}

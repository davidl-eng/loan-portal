import Link from 'next/link';
import { money, fdate, todayNY } from '@/lib/fmt';
import { compute } from '@/lib/engine.mjs';
import { syndicationRows, investorLedger } from '@/lib/syndication.mjs';
import { addDealBroker, removeDealBroker, addParticipation, removeParticipation } from '../../syndication/actions';
import { Pct, ConfirmButton } from '@/app/inputs';

const pc = (x) => (Number(x) * 100).toFixed(2).replace(/\.00$/, '') + '%';

// The deal's brokers and syndicators at a glance: one line each. A syndicator's name opens their draw-by-draw ledger.
export default async function SyndicationCard({ sb, r, canEdit }) {
  const { a, c } = r; const today = todayNY();
  const [{ data: synds }, { data: brokers }, { data: parts }, { data: brand }] = await Promise.all([sb.from('syndicators').select('*').order('name'), sb.from('brokers').select('*').order('name'), sb.from('participations').select('*').eq('account_id', a.id), sb.from('brands').select('name').eq('code', a.brand).maybeSingle()]);
  const lender = `${brand?.name || a.brand} (lender)`;
  const sids = [...new Set((parts || []).map((p) => p.syndicator_id))];
  const { data: payouts } = sids.length ? await sb.from('payouts').select('*').in('syndicator_id', sids).eq('status', 'paid') : { data: [] };
  const B = Object.fromEntries((brokers || []).map((b) => [b.id, b])), S = Object.fromEntries((synds || []).map((s) => [s.id, s]));
  const { draws } = syndicationRows([r], parts || [], synds || [], brokers || []);
  const drawLabel = (did) => { const i = a.draws.findIndex((d) => d.id === did); return i < 0 ? 'a removed draw' : `Draw #${i + 1} (${fdate(a.draws[i].date)})`; };
  const H = () => <input type="hidden" name="account_id" value={a.id} />;

  // brokers: each deal_brokers row with the commission it earns on the draws it covers
  const brokerRows = [...(a.brokers || [])].sort((x, y) => (x.drawId ? 1 : 0) - (y.drawId ? 1 : 0)).map((x) => {
    const hits = draws.flatMap((d) => (d.brokers || []).filter((b) => b.rowId === x.id));
    return { ...x, up: hits[0]?.up ?? x.up ?? Number(B[x.brokerId]?.upfront_pct || 0), tr: hits[0]?.tr ?? x.tr ?? Number(B[x.brokerId]?.trailing_pct || 0),
      comm: hits.reduce((t, b) => t + b.comm, 0), trailing: hits.reduce((t, b) => t + b.trailing, 0) };
  });

  // syndicators: summary from each one's ledger on this deal
  const inv = sids.filter((id) => S[id]).map((id) => ({ s: S[id], L: investorLedger(a, c, parts || [], S[id], B, (payouts || []).filter((p) => p.syndicator_id === id), (x) => compute(x, today)) }))
    .sort((x, y) => y.L.totals.funded - x.L.totals.funded);
  const drawn = a.draws.reduce((t, d) => t + d.amount, 0), rtr = a.draws.reduce((t, d) => t + c.perDraw[d.id].total, 0);
  const sum = (k) => inv.reduce((t, x) => t + x.L.totals[k], 0), z = (x) => (Math.abs(x) < 0.005 ? 0 : x);
  const collectedAll = draws.reduce((t, d) => t + d.collected, 0);

  const M = a.product === 'mca';
  return (<div className="card" id="syndication"><h2>Broker &amp; syndication</h2>
    <h3 style={{ marginTop: 12 }}>Brokers</h3>
    {brokerRows.length === 0 ? <div className="sub">Direct (no broker).</div>
      : <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Broker</th><th>Paid on</th><th className="num">Upfront</th>{!M && <th className="num">Trailing</th>}<th className="num">Upfront commission</th>{!M && <th className="num">Trailing earned</th>}<th /></tr></thead><tbody>
        {brokerRows.map((x) => <tr key={x.id}>
          <td><Link href={`/admin/syndication?tab=brokers&broker=${x.brokerId}`}>{B[x.brokerId]?.name || 'Unknown broker'}</Link></td>
          <td>{M ? 'The advance' : x.drawId ? drawLabel(x.drawId) : x.onLimit ? `Line amount (${money(a.limit)}), with the first draw` : 'Whole line (each draw)'}</td>
          <td className="num">{pc(x.up)}</td>{!M && <td className="num">{pc(x.tr)}</td>}<td className="num">{money(x.comm)}</td>{!M && <td className="num">{money(x.trailing)}</td>}
          <td>{canEdit && <form action={removeDealBroker}><H /><input type="hidden" name="deal_broker_id" value={x.id} /><ConfirmButton className="btn s d" message={`Remove ${B[x.brokerId]?.name || 'this broker'} from ${x.drawId ? 'this draw' : 'this deal'}? Their commission stops counting from now on.`}>Remove</ConfirmButton></form>}</td></tr>)}
      </tbody></table></div>}
    {canEdit && (brokers || []).length > 0 && <details style={{ marginTop: 8 }}><summary className="small">Add a broker</summary>
      <form action={addDealBroker} className="row" style={{ gap: 8, alignItems: 'end', marginTop: 8, flexWrap: 'wrap' }}><H />
        <div><label>Broker</label><select name="broker_id" required style={{ width: 'auto' }}>{brokers.filter((b) => b.active !== false).map((b) => <option key={b.id} value={b.id}>{b.name} ({pc(b.upfront_pct)} upfront{M ? '' : `, ${pc(b.trailing_pct)} trailing`})</option>)}</select></div>
        {M ? <input type="hidden" name="trailing" value="0" /> : <><div><label>Paid on</label><select name="draw_id" style={{ width: 'auto' }}><option value="">Whole line (every draw, incl. future)</option>{a.draws.map((d, i) => <option key={d.id} value={d.id}>Draw #{i + 1} only · {fdate(d.date)} · {money(d.amount)}</option>)}</select></div>
        <div><label>Upfront commission on</label><select name="basis" style={{ width: 'auto' }}><option value="draws">Each draw funded</option><option value="limit">Total line amount ({money(a.limit)}), once</option></select></div>
        <div><label>Upfront %</label><Pct name="upfront" placeholder="standard" /></div>
        <div><label>Trailing %</label><Pct name="trailing" placeholder="standard" /></div></>}
        <button className="btn">Add</button></form>
      <div className="sub small" style={{ marginTop: 6 }}>{M ? 'Several brokers can share a deal. Upfront commission is a % of the advance, paid at funding; MCA advances have no trailing commission. Blank uses the broker\'s standard rate.' : <>Several brokers can share a deal. A broker on the whole line is paid on every draw, including future ones; on one draw, only that draw. If the same broker is on both, that draw's rates win. Blank rates use the broker's standard ones.</>}</div></details>}
    {!brokers?.length && <div className="sub small">Add brokers under Syndication first.</div>}

    <h3 style={{ marginTop: 18 }}>Syndicators</h3>
    {inv.length === 0 ? <div className="sub">Not syndicated: 100% {lender}.</div>
      : <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Investor</th><th className="num">% invested</th><th className="num">Funded</th><th className="num">Payback</th><th className="num">Fee</th><th className="num">Fees to date</th><th className="num">Collected</th><th className="num">Paid out</th><th className="num">Balance</th></tr></thead><tbody>
        {inv.map(({ s, L }) => <tr key={s.id}>
          <td><Link href={`/admin/accounts/${a.id}/investor/${s.id}`}>{s.name}</Link></td>
          <td className="num">{pc(L.totals.pctOfLine)}</td><td className="num">{money(L.totals.funded)}</td><td className="num">{money(L.totals.payback)}</td>
          <td className="num">{pc(L.totals.feePct)}</td><td className="num">{money(L.totals.fee)}</td><td className="num">{money(L.totals.gross)}</td>
          <td className="num">{money(L.totals.withdrawals)}</td><td className="num"><b>{money(L.totals.balance)}</b></td></tr>)}
        <tr className="tot"><td>{lender}</td><td className="num">{pc(drawn > 0 ? z(1 - sum('funded') / drawn) : 1)}</td><td className="num">{money(z(drawn - sum('funded')))}</td><td className="num">{money(z(rtr - sum('payback')))}</td>
          <td /><td className="num">{money(sum('fee'))}<div className="sub small">earned by us</div></td><td className="num">{money(z(collectedAll - sum('gross')))}</td><td /><td /></tr>
        <tr className="tot"><td><b>All syndicators ({inv.length})</b></td><td className="num"><b>{pc(drawn > 0 ? sum('funded') / drawn : 0)}</b></td><td className="num"><b>{money(sum('funded'))}</b></td><td className="num"><b>{money(sum('payback'))}</b></td>
          <td /><td className="num"><b>{money(sum('fee'))}</b></td><td className="num"><b>{money(sum('gross'))}</b></td><td className="num"><b>{money(sum('withdrawals'))}</b></td><td className="num"><b>{money(sum('balance'))}</b></td></tr>
        <tr className="tot"><td><b>Deal total</b></td><td className="num"><b>100%</b></td><td className="num"><b>{money(drawn)}</b></td><td className="num"><b>{money(rtr)}</b></td>
          <td /><td /><td className="num"><b>{money(collectedAll)}</b></td><td /><td /></tr>
      </tbody></table><div className="sub small" style={{ marginTop: 6 }}>Payback is each investor&apos;s share of the full repayment. Collected is their share of cleared collections; balance is what they&apos;ve earned after fees and trailing commission, less what&apos;s been paid out. Click a name for their draw-by-draw ledger.</div></div>}

    {canEdit && (synds || []).length > 0 && <details style={{ marginTop: 8 }}><summary className="small">Manage shares{(parts || []).length ? ` (${parts.length})` : ''}</summary>
      {(parts || []).length > 0 && <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Syndicator</th><th>On</th><th className="num">Share</th><th /></tr></thead><tbody>
        {parts.map((p) => <tr key={p.id}><td>{S[p.syndicator_id]?.name}</td><td>{p.draw_id ? drawLabel(p.draw_id) : 'Whole line (every draw)'}</td><td className="num">{pc(p.share_pct)}</td>
          <td><form action={removeParticipation}><H /><input type="hidden" name="participation_id" value={p.id} /><ConfirmButton className="btn s d" message="Remove this syndicator's share?">Remove</ConfirmButton></form></td></tr>)}</tbody></table>}
      <form action={addParticipation} className="row" style={{ gap: 8, alignItems: 'end', marginTop: 10, flexWrap: 'wrap' }}><H />
        <div><label>Syndicator</label><select name="syndicator_id" required style={{ width: 'auto' }}>{synds.filter((s) => s.active !== false).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label>On</label><select name="draw_id" style={{ width: 'auto' }}><option value="">Whole line (every draw, incl. future)</option>{a.draws.map((d, i) => <option key={d.id} value={d.id}>Draw #{i + 1} only · {fdate(d.date)} · {money(d.amount)}</option>)}</select></div>
        <div><label>Share %</label><Pct name="share" required /></div><button className="btn">Add</button></form></details>}
    {!synds?.length && <div className="sub small">Add syndicators under Syndication first.</div>}
  </div>);
}

import { money, fdate } from '@/lib/fmt';
import { syndicationRows } from '@/lib/syndication.mjs';
import { addDealBroker, removeDealBroker, addParticipation, removeParticipation } from '../../syndication/actions';
import { Pct, ConfirmButton } from '@/app/inputs';

const pc = (x) => (Number(x) * 100).toFixed(2).replace(/\.00$/, '') + '%';

// The deal's broker and syndicators: who's on it, what each funds, and what each has collected.
export default async function SyndicationCard({ sb, r, canEdit }) {
  const { a } = r;
  const [{ data: synds }, { data: brokers }, { data: parts }] = await Promise.all([sb.from('syndicators').select('*').order('name'), sb.from('brokers').select('*').order('name'), sb.from('participations').select('*').eq('account_id', a.id)]);
  const { rows, draws } = syndicationRows([r], parts || [], synds || [], brokers || []);
  const B = Object.fromEntries((brokers || []).map((b) => [b.id, b])), onDeal = new Set((a.brokers || []).map((x) => x.brokerId));
  const drawLabel = (did) => { const i = a.draws.findIndex((d) => d.id === did); return i < 0 ? 'a removed draw' : `Draw #${i + 1} (${fdate(a.draws[i].date)})`; };
  const sName = Object.fromEntries((synds || []).map((s) => [s.id, s.name]));
  const H = () => <input type="hidden" name="account_id" value={a.id} />;
  return (<div className="card" id="syndication"><h2>Broker &amp; syndication</h2>
    <h3 style={{ marginTop: 12 }}>Brokers</h3>
    {(a.brokers || []).length === 0 ? <div className="sub">Direct (no broker).</div>
      : <table className="tight"><thead><tr><th>Broker</th><th>Paid on</th><th className="num">Upfront</th><th className="num">Trailing</th><th /></tr></thead><tbody>
        {[...a.brokers].sort((x, y) => (x.drawId ? 1 : 0) - (y.drawId ? 1 : 0)).map((x) => <tr key={x.id}>
          <td>{B[x.brokerId]?.name || 'Unknown broker'}</td><td>{x.drawId ? drawLabel(x.drawId) : 'Whole line (every draw, incl. future)'}</td>
          <td className="num">{pc(x.up ?? B[x.brokerId]?.upfront_pct ?? 0)}{x.up == null && <span className="sub small"> std</span>}</td>
          <td className="num">{pc(x.tr ?? B[x.brokerId]?.trailing_pct ?? 0)}{x.tr == null && <span className="sub small"> std</span>}</td>
          <td>{canEdit && <form action={removeDealBroker}><H /><input type="hidden" name="deal_broker_id" value={x.id} /><ConfirmButton className="btn s d" message={`Remove ${B[x.brokerId]?.name || 'this broker'} from ${x.drawId ? 'this draw' : 'this deal'}? Their commission stops counting from now on.`}>Remove</ConfirmButton></form>}</td></tr>)}
      </tbody></table>}
    {canEdit && (brokers || []).length > 0 && <form action={addDealBroker} className="row" style={{ gap: 8, alignItems: 'end', marginTop: 10, flexWrap: 'wrap' }}><H />
      <div><label>Add broker</label><select name="broker_id" required style={{ width: 'auto' }}>{brokers.filter((b) => b.active || onDeal.has(b.id)).map((b) => <option key={b.id} value={b.id}>{b.name} ({pc(b.upfront_pct)} upfront, {pc(b.trailing_pct)} trailing)</option>)}</select></div>
      <div><label>Paid on</label><select name="draw_id" style={{ width: 'auto' }}><option value="">Whole line (every draw, incl. future)</option>{a.draws.map((d, i) => <option key={d.id} value={d.id}>Draw #{i + 1} only · {fdate(d.date)} · {money(d.amount)}</option>)}</select></div>
      <div><label>Upfront %</label><Pct name="upfront" placeholder="standard" /></div>
      <div><label>Trailing %</label><Pct name="trailing" placeholder="standard" /></div>
      <button className="btn">Add</button></form>}
    {(a.brokers || []).length > 0 && <div className="sub small" style={{ marginTop: 6 }}>Several brokers can share a deal. A broker on one draw only is paid on that draw; a broker on the whole line is paid on every draw. If the same broker is on both, the draw's rates win for that draw. Blank rates use the broker's standard ones.</div>}
    {!brokers?.length && <div className="sub small">Add brokers under Syndication first.</div>}
    {draws.some((x) => x.brokers?.length) && <div style={{ overflowX: 'auto', marginTop: 10 }}><table className="tight"><thead><tr><th>Draw</th><th>Broker</th><th className="num">Upfront commission</th><th className="num">Trailing earned</th></tr></thead><tbody>
      {draws.flatMap(({ d, brokers: bl }) => (bl || []).map((b) => <tr key={d.id + b.brokerId}><td>{drawLabel(d.id)}</td><td>{B[b.brokerId]?.name}</td><td className="num">{money(b.comm)} <span className="sub small">({pc(b.up)})</span></td><td className="num">{money(b.trailing)} <span className="sub small">({pc(b.tr)})</span></td></tr>))}
    </tbody></table></div>}

    <h3 style={{ marginTop: 18 }}>Syndicators</h3>
    {(parts || []).length > 0 && <table className="tight"><thead><tr><th>Syndicator</th><th>On</th><th className="num">Share</th><th /></tr></thead><tbody>
      {parts.map((p) => <tr key={p.id}><td>{sName[p.syndicator_id]}</td><td>{p.draw_id ? 'Draw of ' + fdate(a.draws.find((d) => d.id === p.draw_id)?.date) : 'Whole line (every draw)'}</td><td className="num">{pc(p.share_pct)}</td>
        <td>{canEdit && <form action={removeParticipation}><H /><input type="hidden" name="participation_id" value={p.id} /><ConfirmButton className="btn s d" message="Remove this syndicator's share?">Remove</ConfirmButton></form>}</td></tr>)}</tbody></table>}
    {canEdit && (synds || []).length > 0 && <form action={addParticipation} className="row" style={{ gap: 8, alignItems: 'end', marginTop: 10 }}><H />
      <div><label>Syndicator</label><select name="syndicator_id" required style={{ width: 'auto' }}>{synds.filter((s) => s.active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      <div><label>On</label><select name="draw_id" style={{ width: 'auto' }}><option value="">Whole line (every draw, incl. future)</option>{a.draws.map((d) => <option key={d.id} value={d.id}>Draw of {fdate(d.date)} · {money(d.amount)}</option>)}</select></div>
      <div><label>Share %</label><Pct name="share" required /></div><button className="btn">Add</button></form>}
    {!synds?.length && <div className="sub small">Add syndicators under Syndication first.</div>}

    {draws.length > 0 && <div style={{ overflowX: 'auto', marginTop: 14 }}><table className="tight"><thead><tr><th>Draw</th><th>Syndicator</th><th className="num">Share</th><th className="num">Funds</th><th className="num">+ Commission</th><th className="num">Contribution</th><th className="num">RTR outstanding</th><th className="num">Collected</th><th className="num">Net to them</th></tr></thead><tbody>
      {draws.map(({ d, comm, ours, collected, outstanding, over }) => [
        ...rows.filter((x) => x.drawId === d.id).map((x) => <tr key={d.id + x.syndicatorId}><td>{fdate(d.date)}</td><td>{x.syndicator}</td><td className="num">{pc(x.share)}</td><td className="num">{money(x.funded)}</td><td className="num">{money(x.commShare)}</td><td className="num"><b>{money(x.contribution)}</b></td><td className="num">{money(x.outstanding)}</td><td className="num">{money(x.gross)}</td><td className="num">{money(x.net)}</td></tr>),
        <tr key={d.id + 'us'} className="tot"><td>{fdate(d.date)}</td><td>Ours (not syndicated){over && <span className="tag bad"> over 100%</span>}</td><td className="num">{pc(ours)}</td><td className="num">{money(d.amount * ours)}</td><td className="num">{money(comm - rows.filter((x) => x.drawId === d.id).reduce((s, x) => s + x.commShare, 0))}</td><td /><td className="num">{money(outstanding * ours)}</td><td className="num">{money(collected * ours)}</td><td /></tr>])}
    </tbody></table><div className="sub small" style={{ marginTop: 6 }}>Contribution = share of the draw plus share of the broker's upfront commission, for syndicators who fund commissions. Net = their share of cleared collections less servicing fee and their share of trailing commission.</div></div>}
  </div>);
}

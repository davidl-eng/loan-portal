import { money, fdate } from '@/lib/fmt';
import { syndicationRows, brokerRates } from '@/lib/syndication.mjs';
import { setDealBroker, addParticipation, removeParticipation } from '../../syndication/actions';
import { Pct, ConfirmButton } from '@/app/inputs';

const pc = (x) => (Number(x) * 100).toFixed(2).replace(/\.00$/, '') + '%';

// The deal's broker and syndicators: who's on it, what each funds, and what each has collected.
export default async function SyndicationCard({ sb, r, canEdit }) {
  const { a } = r;
  const [{ data: synds }, { data: brokers }, { data: parts }] = await Promise.all([sb.from('syndicators').select('*').order('name'), sb.from('brokers').select('*').order('name'), sb.from('participations').select('*').eq('account_id', a.id)]);
  const { rows, draws } = syndicationRows([r], parts || [], synds || [], brokers || []);
  const broker = (brokers || []).find((b) => b.id === a.brokerId); const { up, tr } = brokerRates(a, broker);
  const sName = Object.fromEntries((synds || []).map((s) => [s.id, s.name]));
  const H = () => <input type="hidden" name="account_id" value={a.id} />;
  return (<div className="card" id="syndication"><h2>Broker &amp; syndication</h2>
    <h3 style={{ marginTop: 12 }}>Broker</h3>
    {canEdit ? <form action={setDealBroker} className="row" style={{ gap: 8, alignItems: 'end' }}><H />
      <div><label>Broker</label><select name="broker_id" defaultValue={a.brokerId || ''} style={{ width: 'auto' }}><option value="">Direct (no broker)</option>
        {(brokers || []).filter((b) => b.active || b.id === a.brokerId).map((b) => <option key={b.id} value={b.id}>{b.name} ({pc(b.upfront_pct)} upfront, {pc(b.trailing_pct)} trailing)</option>)}</select></div>
      <div><label>This deal's upfront %</label><Pct name="upfront" defaultValue={a.brokerUp == null ? '' : (a.brokerUp * 100).toFixed(2)} placeholder="standard" /></div>
      <div><label>This deal's trailing %</label><Pct name="trailing" defaultValue={a.brokerTr == null ? '' : (a.brokerTr * 100).toFixed(2)} placeholder="standard" /></div>
      <button className="btn">Save broker</button></form>
      : <div>{broker ? broker.name : 'Direct (no broker)'}</div>}
    {broker && <div className="sub small" style={{ marginTop: 6 }}>{pc(up)} upfront on each draw{a.brokerUp != null ? ' (deal rate)' : ''}, {pc(tr)} of cleared collections{a.brokerTr != null ? ' (deal rate)' : ''}. Leave the deal boxes blank to use the broker's standard rates.</div>}
    {!brokers?.length && <div className="sub small">Add brokers under Syndication first.</div>}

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

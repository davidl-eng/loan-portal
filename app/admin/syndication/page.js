import Link from 'next/link';
import { staffOnly } from '../guard';
import { loadAll } from '@/lib/data';
import { money, fdate } from '@/lib/fmt';
import { syndicationRows, totalsBy } from '@/lib/syndication.mjs';
import { saveSyndicator, saveBroker } from './actions';
import { Pct } from '@/app/inputs';
import { ExcelButton } from '../accounting/client';

export const dynamic = 'force-dynamic';
const pc = (x) => (Number(x) * 100).toFixed(2).replace(/\.00$/, '') + '%';
const TABS = [['syndicators', 'Syndicators'], ['brokers', 'Brokers'], ['deals', 'By deal']];

export default async function Syndication({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const canEdit = ['owner', 'accounting', 'underwriting'].includes(profile.role);
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab : 'syndicators';
  const [list, { data: synds }, { data: brokers }, { data: parts }] = await Promise.all([loadAll(sb), sb.from('syndicators').select('*').order('name'), sb.from('brokers').select('*').order('name'), sb.from('participations').select('*')]);
  const { rows, draws } = syndicationRows(list, parts || [], synds || [], brokers || []);
  const byS = totalsBy(rows, 'syndicatorId');
  const edit = q.edit;
  const Syn = ({ s = {} }) => <form action={saveSyndicator} className="f2" style={{ marginTop: 10 }}>{s.id && <input type="hidden" name="id" value={s.id} />}
    <div><label>Name</label><input name="name" required defaultValue={s.name || ''} /></div><div><label>Contact</label><input name="contact" defaultValue={s.contact || ''} /></div>
    <div><label>Email</label><input name="email" type="email" defaultValue={s.email || ''} /></div><div><label>Phone</label><input name="phone" defaultValue={s.phone || ''} /></div>
    <div><label>Servicing fee %</label><Pct name="fee_pct" defaultValue={((s.fee_pct ?? 0.02) * 100).toFixed(2)} /><div className="sub small">Kept from what they collect</div></div>
    <div><label>Funds their share of broker commission</label><select name="shares_comm" defaultValue={s.shares_comm === false ? 'no' : 'yes'}><option value="yes">Yes: commission pulled upfront with the draw</option><option value="no">No: we carry their part</option></select></div>
    {s.id && <div><label>Status</label><select name="active" defaultValue={s.active === false ? 'no' : 'yes'}><option value="yes">Active</option><option value="no">Inactive</option></select></div>}
    <div style={{ alignSelf: 'end' }}><button className="btn p">{s.id ? 'Save' : 'Add syndicator'}</button></div></form>;
  const Brk = ({ b = {} }) => <form action={saveBroker} className="f2" style={{ marginTop: 10 }}>{b.id && <input type="hidden" name="id" value={b.id} />}
    <div><label>Name</label><input name="name" required defaultValue={b.name || ''} /></div><div><label>Contact</label><input name="contact" defaultValue={b.contact || ''} /></div>
    <div><label>Email</label><input name="email" type="email" defaultValue={b.email || ''} /></div><div><label>Phone</label><input name="phone" defaultValue={b.phone || ''} /></div>
    <div><label>Upfront commission %</label><Pct name="upfront_pct" defaultValue={((b.upfront_pct ?? 0) * 100).toFixed(2)} /><div className="sub small">Of each draw, paid at funding</div></div>
    <div><label>Trailing commission %</label><Pct name="trailing_pct" defaultValue={((b.trailing_pct ?? 0) * 100).toFixed(2)} /><div className="sub small">Of cleared collections</div></div>
    {b.id && <div><label>Status</label><select name="active" defaultValue={b.active === false ? 'no' : 'yes'}><option value="yes">Active</option><option value="no">Inactive</option></select></div>}
    <div style={{ alignSelf: 'end' }}><button className="btn p">{b.id ? 'Save' : 'Add broker'}</button></div></form>;
  const brokerOf = Object.fromEntries((brokers || []).map((b) => [b.id, b]));
  const byB = {}; for (const d of draws) if (d.a.brokerId) { const t = (byB[d.a.brokerId] ||= { deals: new Set(), drawn: 0, comm: 0, trailing: 0 }); t.deals.add(d.a.id); t.drawn += d.d.amount; t.comm += d.comm; t.trailing += d.trailing; }
  const xl = [{ sheet: 'By syndicator and draw', data: [['Syndicator', 'Deal ID', 'Business', 'Draw date', 'Draw', 'Share', 'Funded', 'Commission share', 'Contribution', 'RTR share', 'RTR outstanding', 'Collected', 'Servicing fee', 'Broker trailing', 'Net'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...rows.map((r) => [r.syndicator, r.dealId, r.name, fdate(r.drawDate), r.drawAmt, r.share, r.funded, r.commShare, r.contribution, r.rtrShare, r.outstanding, r.gross, r.fee, r.trailing, r.net].map((v, i) => ({ value: v, type: typeof v === 'number' ? Number : String, ...(i === 5 ? { format: '0.00%' } : typeof v === 'number' ? { format: '$#,##0.00' } : {}) })))] }];
  return (<>
    <div className="row"><div><h1>Syndication &amp; brokers</h1><div className="sub">Add syndicators and brokers here, then put them on a deal from the deal's page.</div></div><span className="sp" /><ExcelButton name="Syndication" sheets={xl} /></div>
    {q.err && <div className="msg err">{q.err}</div>}{q.ok && <div className="msg ok">{q.ok}</div>}
    <div className="tabs" style={{ marginTop: 12 }}>{TABS.map(([k, l]) => <Link key={k} className={tab === k ? 'on' : ''} href={`/admin/syndication?tab=${k}`}>{l}</Link>)}</div>

    {tab === 'syndicators' && <div className="grid" style={{ marginTop: 14 }}>
      <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Syndicator</th><th className="num">Fee</th><th>Commission</th><th className="num">Draws</th><th className="num">Contributed</th><th className="num">RTR outstanding</th><th className="num">Collected</th><th className="num">Net to them</th><th className="num">Cash on cash</th><th /></tr></thead><tbody>
        {(synds || []).map((s) => { const t = byS[s.id] || {}; return <tr key={s.id}><td><b>{s.name}</b>{!s.active && <span className="tag warn" style={{ marginLeft: 6 }}>inactive</span>}<div className="sub small">{[s.contact, s.email].filter(Boolean).join(' · ')}</div></td>
          <td className="num">{pc(s.fee_pct)}</td><td className="small">{s.shares_comm ? 'Funds share' : 'We carry'}</td><td className="num">{t.n || 0}</td><td className="num">{money(t.contribution || 0)}</td><td className="num">{money(t.outstanding || 0)}</td>
          <td className="num">{money(t.gross || 0)}</td><td className="num">{money(t.net || 0)}</td><td className="num">{t.contribution ? (t.net / t.contribution).toFixed(2) + '×' : '—'}</td>
          <td>{canEdit && <Link className="btn s" href={`/admin/syndication?tab=syndicators&edit=${s.id}`}>Edit</Link>}</td></tr>; })}
        {!synds?.length && <tr><td colSpan={10} className="empty">No syndicators yet.</td></tr>}</tbody></table></div>
      {canEdit && <div className="card"><h3>{edit && synds?.find((s) => s.id === edit) ? 'Edit syndicator' : 'Add a syndicator'}</h3><Syn key={edit || 'new'} s={synds?.find((s) => s.id === edit)} /></div>}
    </div>}

    {tab === 'brokers' && <div className="grid" style={{ marginTop: 14 }}>
      <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Broker</th><th className="num">Upfront</th><th className="num">Trailing</th><th className="num">Deals</th><th className="num">Drawn</th><th className="num">Upfront earned</th><th className="num">Trailing earned</th><th /></tr></thead><tbody>
        {(brokers || []).map((b) => { const t = byB[b.id]; return <tr key={b.id}><td><b>{b.name}</b>{!b.active && <span className="tag warn" style={{ marginLeft: 6 }}>inactive</span>}<div className="sub small">{[b.contact, b.email].filter(Boolean).join(' · ')}</div></td>
          <td className="num">{pc(b.upfront_pct)}</td><td className="num">{pc(b.trailing_pct)}</td><td className="num">{t ? t.deals.size : 0}</td><td className="num">{money(t?.drawn || 0)}</td><td className="num">{money(t?.comm || 0)}</td><td className="num">{money(t?.trailing || 0)}</td>
          <td>{canEdit && <Link className="btn s" href={`/admin/syndication?tab=brokers&edit=${b.id}`}>Edit</Link>}</td></tr>; })}
        {!brokers?.length && <tr><td colSpan={8} className="empty">No brokers yet.</td></tr>}</tbody></table></div>
      {canEdit && <div className="card"><h3>{edit && brokers?.find((b) => b.id === edit) ? 'Edit broker' : 'Add a broker'}</h3><Brk key={edit || 'new'} b={brokers?.find((b) => b.id === edit)} /></div>}
    </div>}

    {tab === 'deals' && <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}><table className="tight"><thead><tr><th>Deal</th><th>Draw</th><th className="num">Amount</th><th>Broker</th><th className="num">Commission</th><th>Syndicators</th><th className="num">Ours</th><th className="num">Collected</th><th className="num">RTR outstanding</th></tr></thead><tbody>
      {draws.map(({ a, d, comm, synd, ours, over, collected, outstanding }) => <tr key={d.id}><td><Link href={`/admin/accounts/${a.id}#syndication`}>{a.dealId}</Link> <span className="small">{a.name}</span></td><td>{fdate(d.date)}</td><td className="num">{money(d.amount)}</td>
        <td className="small">{brokerOf[a.brokerId]?.name || '—'}</td><td className="num">{comm ? money(comm) : '—'}</td>
        <td className="small">{rows.filter((r) => r.drawId === d.id).map((r) => `${r.syndicator} ${pc(r.share)}`).join(', ') || '—'}{over && <span className="tag bad"> over 100%</span>}</td>
        <td className="num">{pc(ours)}</td><td className="num">{money(collected)}</td><td className="num">{money(outstanding)}</td></tr>)}
      {!draws.length && <tr><td colSpan={9} className="empty">No draws yet.</td></tr>}</tbody></table></div>}
  </>);
}

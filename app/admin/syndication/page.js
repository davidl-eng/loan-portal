import ProductFilter, { productOf, onlyProduct } from '../product-filter';
import Link from 'next/link';
import SyndReport from './report';
import { staffOnly } from '../guard';
import { loadAll, loadBrands } from '@/lib/data';
import { money, fdate, todayNY } from '@/lib/fmt';
import { syndicationRows, totalsBy, payoutsFor, suggestFloat, brokerLedger } from '@/lib/syndication.mjs';
import { deletePartner, sendPartnerLogin, saveSyndicator, saveBroker, savePayouts, markPayoutPaid, deletePayout, recordContribution, saveSyndSettings, requestFloatFee, requestChargeback, decide, payBroker } from './actions';
import { Money } from '@/app/inputs';
import { ConfirmButton } from '@/app/inputs';
import { Pct } from '@/app/inputs';
import { ExcelButton } from '../accounting/client';
import { saveFundingAccount } from './partner-actions';
import { PartnerAch } from './partner-client';
import { nextBizDay } from '@/lib/ach.mjs';

export const dynamic = 'force-dynamic';
const pc = (x) => (Number(x) * 100).toFixed(2).replace(/\.00$/, '') + '%';
const TABS = [['syndicators', 'Syndicators'], ['payouts', 'Weekly payouts'], ['contributions', 'Contributions'], ['approvals', 'Approvals'], ['brokers', 'Brokers'], ['pay', 'Pay (ACH)'], ['deals', 'By deal'], ['report', 'Syndication report']];
// Most recent Friday on or before a date
const lastFriday = (iso) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 2) % 7)); return d.toISOString().slice(0, 10); };

export default async function Syndication({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const canEdit = ['owner', 'accounting', 'underwriting'].includes(profile.role), isOwner = profile.role === 'owner';
  const tab = TABS.some(([k]) => k === q.tab) ? q.tab : 'syndicators';
  const P = productOf(q);
  const [{ all }, { data: synds }, { data: brokers }, { data: parts }, { data: payouts }, { data: contribs }, { data: floats }, { data: bpays }, { data: settings }, { data: funding }] = await Promise.all([loadAll(sb).then((all) => ({ all })), sb.from('syndicators').select('*').order('name'), sb.from('brokers').select('*').order('name'), sb.from('participations').select('*'),
    sb.from('payouts').select('*').order('week_ending', { ascending: false }), sb.from('contribution_payments').select('*').order('pay_date', { ascending: false }), sb.from('float_fees').select('*').order('created_at', { ascending: false }),
    sb.from('broker_payments').select('*').order('created_at', { ascending: false }), sb.from('syndication_settings').select('*').eq('id', 1).maybeSingle(), sb.from('funding_accounts').select('*').order('name')]);
  const { data: logs } = await sb.from('profiles').select('email,role,syndicator_id,broker_id').or('syndicator_id.not.is.null,broker_id.not.is.null');
  const loginOf = {}; for (const l of logs || []) if (l.role) loginOf[l.syndicator_id || l.broker_id] = l.email;
  const today = todayNY(); const week = /^\d{4}-\d{2}-\d{2}$/.test(q.week || '') ? q.week : lastFriday(today);
  const sName = Object.fromEntries((synds || []).map((x) => [x.id, x.name])), bName = Object.fromEntries((brokers || []).map((x) => [x.id, x.name]));
  const pendingFloat = (floats || []).filter((f) => f.status === 'pending'), pendingCb = (bpays || []).filter((p) => p.kind === 'chargeback' && p.status === 'pending');
  const list = onlyProduct(all, P);
  const bnames = Object.fromEntries((await loadBrands(sb)).map((b) => [b.code, b.name]));
  const { rows, draws } = syndicationRows(list, parts || [], synds || [], brokers || []);
  const full = P ? syndicationRows(all, parts || [], synds || [], brokers || []) : { rows, draws };
  const byS = totalsBy(rows, 'syndicatorId');
  const edit = q.edit;
  const Syn = ({ s = {} }) => <form action={saveSyndicator} className="f2" style={{ marginTop: 10 }}>{s.id && <input type="hidden" name="id" value={s.id} />}
    <div><label>Name</label><input name="name" required defaultValue={s.name || ''} /></div><div><label>Contact</label><input name="contact" defaultValue={s.contact || ''} /></div>
    <div><label>Email</label><input name="email" type="email" defaultValue={s.email || ''} /></div><div><label>Phone</label><input name="phone" defaultValue={s.phone || ''} /></div>
    <div><label>Servicing fee %</label><Pct name="fee_pct" defaultValue={((s.fee_pct ?? 0.02) * 100).toFixed(2)} /><div className="sub small">Kept from what they collect</div></div>
    <div><label>Funds their share of broker commission</label><select name="shares_comm" defaultValue={s.shares_comm === false ? 'no' : 'yes'}><option value="yes">Yes: commission pulled upfront with the draw</option><option value="no">No: we carry their part</option></select></div>
    {s.id && <div><label>Status</label><select name="active" defaultValue={s.active === false ? 'no' : 'yes'}><option value="yes">Active</option><option value="no">Inactive</option></select></div>}
    {isOwner && !loginOf[s.id] && <div style={{ gridColumn: '1 / -1' }}><label className="row" style={{ gap: 8, fontWeight: 400 }}><input type="checkbox" name="login" value="yes" defaultChecked={!s.id} style={{ width: 'auto' }} /> Give them a portal login (an invitation goes to the email above; they'll also appear on the People page)</label></div>}
    <div style={{ alignSelf: 'end' }}><button className="btn p">{s.id ? 'Save' : 'Add syndicator'}</button></div></form>;
  const Brk = ({ b = {} }) => <form action={saveBroker} className="f2" style={{ marginTop: 10 }}>{b.id && <input type="hidden" name="id" value={b.id} />}
    <div><label>Name</label><input name="name" required defaultValue={b.name || ''} /></div><div><label>Contact</label><input name="contact" defaultValue={b.contact || ''} /></div>
    <div><label>Email</label><input name="email" type="email" defaultValue={b.email || ''} /></div><div><label>Phone</label><input name="phone" defaultValue={b.phone || ''} /></div>
    <div><label>Upfront commission %</label><Pct name="upfront_pct" defaultValue={((b.upfront_pct ?? 0) * 100).toFixed(2)} /><div className="sub small">Of each draw, paid at funding</div></div>
    <div><label>Trailing commission %</label><Pct name="trailing_pct" defaultValue={((b.trailing_pct ?? 0) * 100).toFixed(2)} /><div className="sub small">Of cleared collections</div></div>
    {b.id && <div><label>Status</label><select name="active" defaultValue={b.active === false ? 'no' : 'yes'}><option value="yes">Active</option><option value="no">Inactive</option></select></div>}
    {isOwner && !loginOf[b.id] && <div style={{ gridColumn: '1 / -1' }}><label className="row" style={{ gap: 8, fontWeight: 400 }}><input type="checkbox" name="login" value="yes" defaultChecked={!b.id} style={{ width: 'auto' }} /> Give them a portal login (an invitation goes to the email above; they'll also appear on the People page)</label></div>}
    <div style={{ alignSelf: 'end' }}><button className="btn p">{b.id ? 'Save' : 'Add broker'}</button></div></form>;
  const brokerOf = Object.fromEntries((brokers || []).map((b) => [b.id, b]));
  const byB = {}; for (const d of draws) for (const b of d.brokers || []) { const t = (byB[b.brokerId] ||= { deals: new Set(), drawn: 0, comm: 0, trailing: 0 }); t.deals.add(d.a.id); t.drawn += d.d.amount; t.comm += b.comm; t.trailing += b.trailing; }
  const xl = [{ sheet: 'By syndicator and draw', data: [['Syndicator', 'Deal ID', 'Business', 'Draw date', 'Draw', 'Share', 'Funded', 'Commission share', 'Contribution', 'RTR share', 'RTR outstanding', 'Collected', 'Servicing fee', 'Broker trailing', 'Net'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...rows.map((r) => [r.syndicator, r.dealId, r.name, fdate(r.drawDate), r.drawAmt, r.share, r.funded, r.commShare, r.contribution, r.rtrShare, r.outstanding, r.gross, r.fee, r.trailing, r.net].map((v, i) => ({ value: v, ...(i === 5 ? { format: '0.00%' } : typeof v === 'number' ? { format: '$#,##0.00' } : {}) })))] }];
  return (<>
    <div className="row"><div><h1>Syndication &amp; brokers</h1><div className="sub">Add syndicators and brokers here, then put them on a deal from the deal's page.</div></div><span className="sp" /><ExcelButton name="Syndication" sheets={xl} /></div>
    {q.err && <div className="msg err">{q.err}</div>}{q.ok && <div className="msg ok">{q.ok}</div>}
    <div style={{ marginTop: 12 }}><ProductFilter base="/admin/syndication" p={P} keep={{ tab }} /></div>
    {P && ['payouts', 'contributions', 'approvals', 'pay'].includes(tab) && <div className="note small" style={{ marginTop: 10 }}>This tab always covers both Line of credit and MCA: payouts, contributions and payments are per syndicator or broker, not per product.</div>}
    <div className="tabs" style={{ marginTop: 12 }}>{TABS.map(([k, l]) => <Link key={k} className={tab === k ? 'on' : ''} href={`/admin/syndication?${new URLSearchParams({ tab: k, ...(P ? { p: P } : {}) })}`}>{l}{k === 'approvals' && pendingFloat.length + pendingCb.length > 0 ? ` (${pendingFloat.length + pendingCb.length})` : ''}</Link>)}</div>
    {tab === 'payouts' && await Payouts({ week, list: all, synds: synds || [], brokers: brokers || [], parts: parts || [], payouts: payouts || [], contribs: contribs || [], floats: floats || [], settings: settings || {}, canEdit, sName })}
    {tab === 'contributions' && <Contributions {...{ rows: full.rows, synds: synds || [], payouts: payouts || [], contribs: contribs || [], floats: floats || [], settings: settings || {}, canEdit, sName, funding: funding || [], bankRole: ['owner', 'accounting'].includes(profile.role) }} />}
    {tab === 'pay' && await PayAch({ sb, profile, payouts: payouts || [], synds: synds || [], brokers: brokers || [], draws: full.draws, bpays: bpays || [], today })}
    {tab === 'approvals' && <Approvals {...{ pendingFloat, pendingCb, floats: floats || [], bpays: bpays || [], sName, bName, list: all, canEdit }} />}
    {tab === 'brokers' && q.broker && <BrokerLedger {...{ b: (brokers || []).find((x) => x.id === q.broker), draws, bpays: bpays || [], canEdit, today }} />}

    {tab === 'syndicators' && <div className="grid" style={{ marginTop: 14 }}>
      <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Syndicator</th><th className="num">Fee</th><th>Commission</th><th className="num">Draws</th><th className="num">Contributed</th><th className="num">RTR outstanding</th><th className="num">Collected</th><th className="num">Net to them</th><th className="num">Cash on cash</th><th /></tr></thead><tbody>
        {(synds || []).map((s) => { const t = byS[s.id] || {}; return <tr key={s.id}><td><Link href={`/admin/syndication/partner?kind=syndicator&id=${s.id}`}><b>{s.name}</b></Link>{!s.active && <span className="tag warn" style={{ marginLeft: 6 }}>inactive</span>}<div className="sub small">{[s.contact, s.email].filter(Boolean).join(' · ')}</div><Login kind="syndicator" p={s} email={loginOf[s.id]} isOwner={isOwner} /></td>
          <td className="num">{pc(s.fee_pct)}</td><td className="small">{s.shares_comm ? 'Funds share' : 'We carry'}</td><td className="num">{t.n || 0}</td><td className="num">{money(t.contribution || 0)}</td><td className="num">{money(t.outstanding || 0)}</td>
          <td className="num">{money(t.gross || 0)}</td><td className="num">{money(t.net || 0)}</td><td className="num">{t.contribution ? (t.net / t.contribution).toFixed(2) + '×' : '—'}</td>
          <td className="nw"><Link className="btn s p" href={`/admin/syndication/partner?kind=syndicator&id=${s.id}`}>Open</Link> {canEdit && <Link className="btn s" href={`/admin/syndication?tab=syndicators&edit=${s.id}`}>Edit</Link>} {isOwner && <Del kind="syndicator" id={s.id} name={s.name} n={t.n || 0} />}</td></tr>; })}
        {!synds?.length && <tr><td colSpan={10} className="empty">No syndicators yet.</td></tr>}</tbody></table></div>
      {canEdit && <div className="card"><h3>{edit && synds?.find((s) => s.id === edit) ? 'Edit syndicator' : 'Add a syndicator'}</h3><Syn key={edit || 'new'} s={synds?.find((s) => s.id === edit)} /></div>}
    </div>}

    {tab === 'brokers' && !q.broker && <div className="grid" style={{ marginTop: 14 }}>
      <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Broker</th><th className="num">Upfront</th><th className="num">Trailing</th><th className="num">Deals</th><th className="num">Drawn</th><th className="num">Upfront earned</th><th className="num">Trailing earned</th><th /></tr></thead><tbody>
        {(brokers || []).map((b) => { const t = byB[b.id]; return <tr key={b.id}><td><Link href={`/admin/syndication/partner?kind=broker&id=${b.id}`}><b>{b.name}</b></Link>{!b.active && <span className="tag warn" style={{ marginLeft: 6 }}>inactive</span>}<div className="sub small">{[b.contact, b.email].filter(Boolean).join(' · ')}</div><Login kind="broker" p={b} email={loginOf[b.id]} isOwner={isOwner} /></td>
          <td className="num">{pc(b.upfront_pct)}</td><td className="num">{pc(b.trailing_pct)}</td><td className="num">{t ? t.deals.size : 0}</td><td className="num">{money(t?.drawn || 0)}</td><td className="num">{money(t?.comm || 0)}</td><td className="num">{money(t?.trailing || 0)}</td>
          <td className="nw"><Link className="btn s p" href={`/admin/syndication/partner?kind=broker&id=${b.id}`}>Open</Link> <Link className="btn s" href={`/admin/syndication?tab=brokers&broker=${b.id}`}>Commissions</Link> {canEdit && <Link className="btn s" href={`/admin/syndication?tab=brokers&edit=${b.id}`}>Edit</Link>} {isOwner && <Del kind="broker" id={b.id} name={b.name} n={t ? t.deals.size : 0} />}</td></tr>; })}
        {!brokers?.length && <tr><td colSpan={8} className="empty">No brokers yet.</td></tr>}</tbody></table></div>
      {canEdit && <div className="card"><h3>{edit && brokers?.find((b) => b.id === edit) ? 'Edit broker' : 'Add a broker'}</h3><Brk key={edit || 'new'} b={brokers?.find((b) => b.id === edit)} /></div>}
    </div>}

    {tab === 'report' && <SyndReport {...{ q, list, rows, draws, synds: synds || [], payouts: payouts || [], brandName: (c) => bnames[c] || c, today, P }} />}
    {tab === 'deals' && <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}><table className="tight"><thead><tr><th>Deal</th><th>Draw</th><th className="num">Amount</th><th>Broker</th><th className="num">Commission</th><th>Syndicators</th><th className="num">Lender share</th><th className="num">Collected</th><th className="num">RTR outstanding</th></tr></thead><tbody>
      {draws.map(({ a, d, comm, brokers: bl, synd, ours, over, collected, outstanding }) => <tr key={d.id}><td><Link href={`/admin/accounts/${a.id}#syndication`}>{a.dealId}</Link> <span className="small">{a.name}</span></td><td>{fdate(d.date)}</td><td className="num">{money(d.amount)}</td>
        <td className="small">{(bl || []).map((b) => `${brokerOf[b.brokerId]?.name || '?'} ${pc(b.up)}`).join(', ') || '—'}</td><td className="num">{comm ? money(comm) : '—'}</td>
        <td className="small">{rows.filter((r) => r.drawId === d.id).map((r) => `${r.syndicator} ${pc(r.share)}`).join(', ') || '—'}{over && <span className="tag bad"> over 100%</span>}</td>
        <td className="num">{pc(ours)}</td><td className="num">{money(collected)}</td><td className="num">{money(outstanding)}</td></tr>)}
      {!draws.length && <tr><td colSpan={9} className="empty">No draws yet.</td></tr>}</tbody></table></div>}
  </>);
}

const D = (iso) => (iso ? fdate(iso) : '—');

export async function Payouts({ week, list, synds, brokers, parts, payouts, contribs, floats, settings, canEdit, sName }) {
  const memo = {}; const rowsAt = (d) => (memo[d] ||= syndicationRows(list, parts, synds, brokers, d).rows);
  const rows = rowsAt(week);
  const cur = payouts.filter((p) => p.week_ending === week);
  const usable = floats.filter((f) => f.status === 'approved' && (!f.payout_id || cur.some((p) => p.id === f.payout_id))).map((f) => ({ ...f, payout_id: null }));
  const calc = payoutsFor(week, rows, synds, { payouts, contributions: contribs, floatFees: usable, settings, rowsAt });
  const saved = Object.fromEntries(cur.map((p) => [p.syndicator_id, p]));
  const xl = [{ sheet: 'Payouts ' + week, data: [['Syndicator', 'Week ending', 'Available', 'Float fee', 'Withheld for contribution', 'Payout', 'Status', 'Paid', 'Reference'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...calc.map((p) => { const s = saved[p.syndicatorId]; return [p.name, week, p.available, s ? Number(s.float_fee) : p.floatFee, s ? Number(s.withheld) : p.withheld, s ? Number(s.net) : Math.max(0, p.net), s ? s.status : 'not saved', s?.paid_date || '', s?.ref || '']
      .map((v) => ({ value: v, ...(typeof v === 'number' ? { format: '$#,##0.00' } : {}) })); })] }];
  return (<div className="grid" style={{ marginTop: 14 }}>
    <div className="card"><form className="row" style={{ gap: 8, alignItems: 'end' }}><input type="hidden" name="tab" value="payouts" />
      <div><label>Week ending</label><input type="date" name="week" defaultValue={week} /></div><button className="btn">Show</button><span className="sp" />
      <ExcelButton name={`Syndicator payouts ${week}`} sheets={xl} /></form>
      <p className="sub small" style={{ marginTop: 8 }}>Each syndicator's share of payments cleared through this date, less their servicing fee and share of trailing broker commission, less what they've already been paid. Approved float fees come out first, then {settings.withhold === false ? 'nothing is withheld (withholding is off)' : 'any contribution they still owe'}. <b>Withheld</b> is money held back from a payout because the syndicator hasn't sent in all the capital for their share yet; it's credited toward what they owe, and payouts go out in full once they're caught up. A returned payment after a payout reduces the next one.</p></div>
    <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Syndicator</th><th className="num">Collected (gross)</th><th className="num">Fee + trailing</th><th className="num">Already paid</th><th className="num">Available</th><th className="num">Float fee</th><th className="num" title="Held back from this payout toward capital the syndicator still owes for their share of the draws (and broker commission). It counts as their contribution once held.">Withheld ⓘ</th><th className="num">Payout</th><th>Status</th><th /></tr></thead><tbody>
      {calc.map((p) => { const s = saved[p.syndicatorId]; return <tr key={p.syndicatorId}><td><b>{p.name}</b>{p.basis === 'fixed_rate' && <div className="sub small">fixed rate: interest {money(p.interest)} on {money(p.capital)}</div>}{p.mgmtFee > 0 && <div className="sub small">management fee {money(p.mgmtFee)}</div>}{p.due === false && <div className="sub small">not a pay week ({synds.find((x) => x.id === p.syndicatorId)?.pay_freq})</div>}{p.contributionDue > 0 && <div className="sub small">owes {money(p.contributionDue)} in contributions</div>}</td>
        <td className="num">{money(p.thisWeek.gross)}</td><td className="num">{money(p.thisWeek.fee + p.thisWeek.trailing)}</td><td className="num">{money(p.distributed)}</td>
        <td className="num">{p.available < 0 ? <span className="tag bad">{money(p.available)} owed back</span> : money(p.available)}</td>
        <td className="num">{money(s ? Number(s.float_fee) : p.floatFee)}</td><td className="num">{money(s ? Number(s.withheld) : p.withheld)}</td><td className="num"><b>{money(s ? Number(s.net) : Math.max(0, p.net))}</b></td>
        <td>{s ? (s.status === 'paid' ? <span className="tag ok">Paid {D(s.paid_date)}{s.ref ? ' · ' + s.ref : ''}</span> : <span className="tag warn">Draft</span>) : <span className="small">not saved</span>}</td>
        <td className="nw">{canEdit && s?.status === 'draft' && <><form action={markPayoutPaid} className="row" style={{ gap: 4 }}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="week" value={week} />
          <input type="date" name="paid_date" required style={{ width: 140 }} /><input name="ref" placeholder="Ref / trace" style={{ width: 110 }} /><button className="btn s p">Mark paid</button></form>
          <form action={deletePayout}><input type="hidden" name="id" value={s.id} /><input type="hidden" name="week" value={week} /><ConfirmButton className="btn s d" message="Delete this draft payout?">Delete draft</ConfirmButton></form></>}</td></tr>; })}
      {!calc.length && <tr><td colSpan={10} className="empty">No syndicators on any draw yet.</td></tr>}</tbody></table>
      {canEdit && calc.length > 0 && <form action={savePayouts} style={{ marginTop: 12 }}><input type="hidden" name="week" value={week} /><button className="btn p">Save payouts for week ending {D(week)}</button>
        <span className="sub small" style={{ marginLeft: 8 }}>Saves drafts; re-saving recalculates any drafts for this week. Pay drafts by ACH on the Pay (ACH) tab, or mark them paid here.</span></form>}</div>
    <div className="card"><h3>Payout history</h3><table className="tight"><thead><tr><th>Week ending</th><th>Syndicator</th><th className="num">Float fee</th><th className="num">Withheld</th><th className="num">Paid</th><th>Status</th></tr></thead><tbody>
      {payouts.slice(0, 60).map((p) => <tr key={p.id}><td><Link href={`/admin/syndication?tab=payouts&week=${p.week_ending}`}>{D(p.week_ending)}</Link></td><td>{sName[p.syndicator_id]}</td><td className="num">{money(Number(p.float_fee))}</td><td className="num">{money(Number(p.withheld))}</td><td className="num">{money(Number(p.net))}</td><td>{p.status === 'paid' ? `Paid ${D(p.paid_date)}` : 'Draft'}</td></tr>)}
      {!payouts.length && <tr><td colSpan={6} className="empty">No payouts yet.</td></tr>}</tbody></table></div>
  </div>);
}

export function Contributions({ rows, synds, payouts, contribs, floats, settings, canEdit, sName, funding = [], bankRole }) {
  const F = Object.fromEntries(funding.map((f) => [f.id, f]));
  const by = synds.map((s) => { const mine = rows.filter((r) => r.syndicatorId === s.id); const owed = mine.reduce((t, r) => t + r.contribution, 0);
    const recd = contribs.filter((c) => c.syndicator_id === s.id && c.kind !== 'return_of_capital').reduce((t, c) => t + Number(c.amount), 0), held = payouts.filter((p) => p.syndicator_id === s.id).reduce((t, p) => t + Number(p.withheld), 0);
    const pend = floats.filter((f) => f.syndicator_id === s.id && f.status === 'pending').reduce((t, f) => t + Number(f.amount), 0);
    return { s, owed, recd, held, due: Math.max(0, Math.round((owed - recd - held) * 100) / 100), pend }; }).filter((x) => x.owed || x.recd);
  return (<div className="grid" style={{ marginTop: 14 }}>
    <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Syndicator</th><th className="num">Contributions owed</th><th className="num">Received</th><th className="num">Withheld from payouts</th><th className="num">Still due</th><th>Float fee</th></tr></thead><tbody>
      {by.map((x) => <tr key={x.s.id}><td><b>{x.s.name}</b></td><td className="num">{money(x.owed)}</td><td className="num">{money(x.recd)}</td><td className="num">{money(x.held)}</td>
        <td className="num">{x.due > 0 ? <span className="tag warn">{money(x.due)}</span> : money(0)}</td>
        <td>{canEdit && x.due > 0 && <form action={requestFloatFee} className="row" style={{ gap: 4 }}><input type="hidden" name="syndicator_id" value={x.s.id} />
          <Money name="amount" defaultValue={suggestFloat(x.due, settings.float_rate)} /><input name="note" placeholder="Note" style={{ width: 120 }} /><button className="btn s">Request approval</button></form>}
          {x.pend > 0 && <div className="sub small">{money(x.pend)} waiting for approval</div>}</td></tr>)}
      {!by.length && <tr><td colSpan={6} className="empty">No contributions owed yet. They appear once a syndicator is on a draw.</td></tr>}</tbody></table>
      <div className="sub small" style={{ marginTop: 6 }}>Suggested float fee = still due × {(Number(settings.float_rate || 0) * 100).toFixed(2)}% a year for one week. It's only charged after an owner, accounting or underwriting approves it.</div></div>
    {canEdit && <div className="grid g2">
      <div className="card"><h3>Record a contribution received</h3><form action={recordContribution} className="f2">
        <div><label>Syndicator</label><select name="syndicator_id" required>{synds.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label>Type</label><select name="kind"><option value="capital">Capital received</option><option value="return_of_capital">Capital returned to them</option></select></div>
        <div><label>Our bank account</label><select name="funding_account_id"><option value="">—</option>{funding.filter((f) => f.active).map((f) => <option key={f.id} value={f.id}>{f.name}{f.last4 ? ' ••' + f.last4 : ''}</option>)}</select></div>
        <div><label>Amount</label><Money name="amount" required /></div><div><label>Date received</label><input type="date" name="pay_date" required /></div>
        <div><label>Reference</label><input name="ref" placeholder="Wire / ACH ref" /></div><div><label>Note</label><input name="note" /></div>
        <div style={{ alignSelf: 'end' }}><button className="btn p">Record</button></div></form></div>
      <div className="card"><h3>Settings</h3><form action={saveSyndSettings} className="f2">
        <div><label>Withhold unpaid contributions from payouts</label><select name="withhold" defaultValue={settings.withhold === false ? 'no' : 'yes'}><option value="yes">Yes</option><option value="no">No</option></select></div>
        <div><label>Float rate (annual %)</label><Pct name="float_rate" defaultValue={(Number(settings.float_rate ?? 0.12) * 100).toFixed(2)} /></div>
        <input type="hidden" name="grace_days" value={settings.grace_days ?? 7} />
        <div style={{ alignSelf: 'end' }}><button className="btn">Save</button></div></form></div></div>}
    <div className="card"><h3>Contributions received</h3><table className="tight"><tbody>{contribs.slice(0, 50).map((c) => <tr key={c.id}><td>{D(c.pay_date)}</td><td>{sName[c.syndicator_id]}</td><td>{c.kind === 'return_of_capital' ? 'Returned' : 'Received'}</td><td className="num">{money(Number(c.amount))}</td><td className="small">{[F[c.funding_account_id]?.name, c.ref, c.note].filter(Boolean).join(' · ')}</td></tr>)}
      {!contribs.length && <tr><td className="empty">None yet.</td></tr>}</tbody></table></div>
    <div className="card"><h3>Our bank accounts (where capital sits)</h3>
      <table className="tight"><thead><tr><th>Name</th><th>Bank</th><th>Last 4</th><th>Purpose</th><th>GL cash account</th><th /></tr></thead><tbody>
        {funding.map((f) => bankRole ? <tr key={f.id}><td colSpan={6}><form action={saveFundingAccount} className="row" style={{ gap: 4 }}><input type="hidden" name="id" value={f.id} />
          <input name="name" defaultValue={f.name} style={{ width: 170 }} /><input name="bank_name" defaultValue={f.bank_name || ''} placeholder="Bank" style={{ width: 130 }} /><input name="last4" defaultValue={f.last4 || ''} placeholder="Last 4" style={{ width: 70 }} />
          <input name="purpose" defaultValue={f.purpose || ''} placeholder="Purpose" style={{ width: 150 }} /><input name="gl_code" defaultValue={f.gl_code || ''} placeholder="e.g. 1010" style={{ width: 90 }} />
          <select name="active" defaultValue={f.active ? 'yes' : 'no'} style={{ width: 'auto' }}><option value="yes">Active</option><option value="no">Inactive</option></select><button className="btn s">Save</button></form></td></tr>
          : <tr key={f.id}><td>{f.name}</td><td>{f.bank_name}</td><td>{f.last4 && '••' + f.last4}</td><td>{f.purpose}</td><td>{f.gl_code}</td><td /></tr>)}
        {!funding.length && <tr><td colSpan={6} className="empty">None yet.</td></tr>}</tbody></table>
      {bankRole && <form action={saveFundingAccount} className="row" style={{ gap: 4, marginTop: 8 }}><input name="name" required placeholder="Name, e.g. Syndication capital" style={{ width: 170 }} /><input name="bank_name" placeholder="Bank" style={{ width: 130 }} />
        <input name="last4" placeholder="Last 4" style={{ width: 70 }} /><input name="purpose" placeholder="Purpose" style={{ width: 150 }} /><input name="gl_code" placeholder="GL cash acct" style={{ width: 90 }} /><button className="btn s p">Add</button></form>}
      <div className="sub small" style={{ marginTop: 6 }}>Only a name and the last 4 digits are kept here. The GL cash account is the account number in your books, used in the general-ledger export.</div></div>
  </div>);
}

// Syndicator payouts (saved drafts, paid by ACH) and broker commissions due, built into one ACH credit file.
export async function PayAch({ sb, profile, payouts, synds, brokers, draws, bpays, today }) {
  if (!['owner', 'accounting'].includes(profile.role)) return <div className="card" style={{ marginTop: 14 }}>Only owner and accounting can build payout files.</div>;
  const [{ data: banks }, { data: origs }] = await Promise.all([sb.from('partner_bank_accounts').select('id,syndicator_id,broker_id,last4').eq('active', true), sb.from('ach_originators').select('code,company_name').order('code')]);
  const bankOf = (col, id) => (banks || []).find((b) => b[col] === id);
  const items = [];
  for (const p of payouts.filter((x) => x.status === 'draft' && Number(x.net) > 0)) { const s = synds.find((x) => x.id === p.syndicator_id); const bk = bankOf('syndicator_id', p.syndicator_id);
    const ach = (s?.payout_method || 'ach') === 'ach';
    items.push({ field: 'payout', value: p.id, payee: s?.name, what: `Payout, week ending ${D(p.week_ending)}`, amount: Number(p.net), ok: !!bk && ach, last4: bk?.last4, why: !ach ? `paid by ${s.payout_method}` : 'no bank account' }); }
  for (const b of brokers) { const L = brokerLedger(draws, bpays, b.id); const bk = bankOf('broker_id', b.id); const ach = (b.payout_method || 'ach') === 'ach';
    for (const r of L.rows.filter((r) => r.due > 0.004 && !r.pendingCb && !r.chargedBack)) items.push({ field: 'broker', value: `${b.id}|upfront|${r.d.id}|${r.due.toFixed(2)}`, payee: b.name, what: `Upfront commission · ${r.a.dealId} draw ${D(r.d.date)}`, amount: r.due, ok: !!bk && ach, last4: bk?.last4, why: !ach ? `paid by ${b.payout_method}` : 'no bank account' });
    if (L.trailingDue > 0.004) items.push({ field: 'broker', value: `${b.id}|trailing||${L.trailingDue.toFixed(2)}`, payee: b.name, what: `Trailing commission through ${D(today)}`, amount: L.trailingDue, ok: !!bk && ach, last4: bk?.last4, why: !ach ? `paid by ${b.payout_method}` : 'no bank account' }); }
  return (<div className="grid" style={{ marginTop: 14 }}>
    <div className="card"><h3>Pay syndicators and brokers by ACH</h3>
      <p className="sub small">Ticked items go into one ACH credit file (syndicator payouts and commissions in separate batches). Building it marks the payouts paid and records the commission payments, each with its trace number. Upload the file to the bank the same day. Save weekly payouts first; they appear here as drafts.</p>
      <PartnerAch items={items} originators={origs || []} defaultOrig={(origs || []).some((o) => o.code === 'TrlnPmt') ? 'TrlnPmt' : origs?.[0]?.code} effective={nextBizDay(today)} /></div>
  </div>);
}

export function Approvals({ pendingFloat, pendingCb, floats, bpays, sName, bName, list, canEdit }) {
  const draw = Object.fromEntries(list.flatMap(({ a }) => a.draws.map((d) => [d.id, `${a.dealId} ${a.name}, draw of ${fdate(d.date)}`])));
  const Decide = ({ kind, id, no }) => canEdit ? <form action={decide} className="row" style={{ gap: 4 }}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
    <input name="decision_note" placeholder="Note (optional)" style={{ width: 150 }} /><button className="btn s p" name="decision" value="approve">Approve</button><button className="btn s d" name="decision" value="no">{no}</button></form> : null;
  const done = [...floats.filter((f) => f.status !== 'pending').map((f) => ({ t: f.decided_at, what: `Float fee ${money(Number(f.amount))} · ${sName[f.syndicator_id]}`, st: f.status, by: f.decided_by, note: f.decision_note })),
    ...bpays.filter((p) => p.kind === 'chargeback' && p.status !== 'pending').map((p) => ({ t: p.decided_at, what: `Chargeback ${money(Number(p.amount))} · ${bName[p.broker_id]}`, st: p.status, by: p.decided_by, note: p.decision_note }))].sort((x, y) => (x.t < y.t ? 1 : -1));
  return (<div className="grid" style={{ marginTop: 14 }}>
    <div className="card"><h3>Waiting for approval</h3><p className="sub small">Float fees and broker chargebacks are only charged once an owner, accounting or underwriting approves them. Each decision records who made it.</p>
      <table className="tight"><tbody>
        {pendingFloat.map((f) => <tr key={f.id}><td><span className="tag warn">Float fee</span></td><td><b>{sName[f.syndicator_id]}</b> · {money(Number(f.amount))}<div className="sub small">Requested by {f.requested_by}{f.note ? ' · ' + f.note : ''}</div></td><td><Decide kind="float" id={f.id} no="Waive" /></td></tr>)}
        {pendingCb.map((p) => <tr key={p.id}><td><span className="tag warn">Chargeback</span></td><td><b>{bName[p.broker_id]}</b> · {money(Number(p.amount))} · {draw[p.draw_id] || ''}<div className="sub small">Requested by {p.requested_by} · {p.note}</div></td><td><Decide kind="cb" id={p.id} no="Reject" /></td></tr>)}
        {!pendingFloat.length && !pendingCb.length && <tr><td className="empty">Nothing waiting.</td></tr>}</tbody></table></div>
    <div className="card"><h3>Decided</h3><table className="tight"><tbody>{done.slice(0, 50).map((x, i) => <tr key={i}><td className="nw">{x.t ? new Date(x.t).toLocaleDateString('en-US') : ''}</td><td>{x.what}</td><td><span className={'tag ' + (x.st === 'approved' ? 'ok' : 'warn')}>{x.st}</span></td><td className="small">{x.by}{x.note ? ' · ' + x.note : ''}</td></tr>)}
      {!done.length && <tr><td className="empty">None yet.</td></tr>}</tbody></table></div>
  </div>);
}

export function BrokerLedger({ b, draws, bpays, canEdit, today }) {
  if (!b) return <div className="card" style={{ marginTop: 14 }}>Broker not found.</div>;
  const L = brokerLedger(draws, bpays, b.id);
  return (<div className="grid" style={{ marginTop: 14 }}>
    <div className="row"><h2>{b.name}: commissions</h2><span className="sp" /><Link className="btn s" href="/admin/syndication?tab=brokers">← All brokers</Link></div>
    <div className="grid g6"><div className="card kpi"><div className="l">Upfront due</div><div className="v">{money(L.upfrontDue)}</div></div><div className="card kpi"><div className="l">Trailing due</div><div className="v">{money(L.trailingDue)}</div><div className="s">{money(L.trailingEarned)} earned</div></div><div className="card kpi"><div className="l">Charged back</div><div className="v">{money(L.chargedBack)}</div></div></div>
    <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Deal</th><th>Draw</th><th className="num">Amount</th><th className="num">Commission</th><th className="num">Paid</th><th className="num">Charged back</th><th className="num">Due</th><th /></tr></thead><tbody>
      {L.rows.map((r) => <tr key={r.d.id}><td><Link href={`/admin/accounts/${r.a.id}#syndication`}>{r.a.dealId}</Link> <span className="small">{r.a.name}</span></td><td>{fdate(r.d.date)}</td><td className="num">{money(r.d.amount)}</td><td className="num">{money(r.comm)}</td><td className="num">{money(r.paid)}</td>
        <td className="num">{r.chargedBack ? money(r.chargedBack) : '—'}{r.pendingCb && <div className="sub small">chargeback pending</div>}</td><td className="num">{money(r.due)}</td>
        <td className="nw">{canEdit && <>{r.due > 0.004 && <form action={payBroker} className="row" style={{ gap: 4 }}><input type="hidden" name="broker_id" value={b.id} /><input type="hidden" name="draw_id" value={r.d.id} /><input type="hidden" name="kind" value="upfront" />
          <input type="hidden" name="amount" value={r.due} /><input type="date" name="pay_date" defaultValue={today} style={{ width: 140 }} /><input name="ref" placeholder="Ref" style={{ width: 90 }} /><button className="btn s p">Mark {money(r.due)} paid</button></form>}
          {r.paid > 0 && !r.pendingCb && <details><summary className="small">Request chargeback</summary><form action={requestChargeback} className="row" style={{ gap: 4 }}><input type="hidden" name="broker_id" value={b.id} /><input type="hidden" name="draw_id" value={r.d.id} />
            <Money name="amount" defaultValue={r.paid - r.chargedBack} /><input name="note" required placeholder="Reason, e.g. defaulted in first 30 days" style={{ width: 220 }} /><button className="btn s">Send for approval</button></form></details>}</>}</td></tr>)}
      {!L.rows.length && <tr><td colSpan={8} className="empty">No deals with this broker yet.</td></tr>}</tbody></table></div>
    {canEdit && L.trailingDue > 0.004 && <div className="card"><h3>Pay trailing commission</h3><form action={payBroker} className="row" style={{ gap: 6 }}><input type="hidden" name="broker_id" value={b.id} /><input type="hidden" name="kind" value="trailing" />
      <Money name="amount" defaultValue={L.trailingDue} /><input type="date" name="pay_date" defaultValue={today} /><input name="ref" placeholder="Ref" /><button className="btn p">Record payment</button></form></div>}
  </div>);
}

// Delete button for a syndicator or broker (owners only; the server refuses once money has moved).
function Del({ kind, id, name, n }) {
  return <form action={deletePartner} style={{ display: 'inline' }}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={id} />
    <ConfirmButton className="btn s d" message={`Delete ${name}?` + (n ? ` This also removes ${kind === 'broker' ? 'it from' : 'its shares in'} ${n} ${kind === 'broker' ? 'deal' : 'draw'}${n === 1 ? '' : 's'}.` : '') + ' Its bank details, documents and portal login access are removed too. This cannot be undone.'}>Delete</ConfirmButton></form>;
}

// Portal login status for a syndicator or broker, with a button to send one.
function Login({ kind, p, email, isOwner }) {
  if (email) return <div className="small"><Link href="/admin/people"><span className="tag ok">Login</span></Link> <span className="sub">{email}</span></div>;
  return <div className="small"><span className="tag warn">No login</span>{isOwner && <form action={sendPartnerLogin} style={{ display: 'inline', marginLeft: 6 }}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={p.id} />
    <button className="btn s" disabled={!p.email} title={p.email ? '' : 'Add an email first'}>Send login</button></form>}</div>;
}

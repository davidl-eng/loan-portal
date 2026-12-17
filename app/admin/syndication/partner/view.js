import Link from 'next/link';
import { loadAll } from '@/lib/data';
import { money, fdate, todayNY } from '@/lib/fmt';
import { syndicationRows, totalsBy, capitalOf, PPY, brokerLedger } from '@/lib/syndication.mjs';
import { saveSyndicator, saveBroker, deletePartner } from '../actions';
import { savePartnerBank, uploadPartnerDoc, deletePartnerDoc } from '../partner-actions';
import { RevealPartner } from '../partner-client';
import { Money, Pct, ConfirmButton } from '@/app/inputs';

const pc = (x) => (Number(x || 0) * 100).toFixed(2).replace(/\.00$/, '') + '%';
const D = (iso) => (iso ? fdate(iso) : '—');
const DOCS = { voided_check: 'Voided check', agreement: 'Agreement', w9: 'W-9', id: 'ID', other: 'Other' };
const RET = { deal_share: 'Share of deal collections', fixed_rate: 'Fixed rate on capital' };

// One syndicator or broker: profile and return terms, capital, bank account, documents and history.
export async function PartnerView({ q, sb, profile }) {
  const kind = q.kind === 'broker' ? 'broker' : 'syndicator';
  const bank = ['owner', 'accounting'].includes(profile.role), canEdit = bank || profile.role === 'underwriting';
  const col = kind + '_id';
  const [{ data: p }, { data: banks }, { data: docs }, { data: funding }] = await Promise.all([
    sb.from(kind === 'broker' ? 'brokers' : 'syndicators').select('*').eq('id', q.id).maybeSingle(),
    bank ? sb.from('partner_bank_accounts').select('id,holder,bank_name,routing,last4,acct_type,verified,active,created_at').eq(col, q.id).eq('active', true) : Promise.resolve({ data: [] }),
    canEdit ? sb.from('partner_docs').select('*').eq(col, q.id).order('created_at', { ascending: false }) : Promise.resolve({ data: [] }),
    sb.from('funding_accounts').select('*').order('name')]);
  if (!p) return <div className="card">Not found. <Link href="/admin/syndication">Back</Link></div>;
  const b = banks?.[0];
  const urls = canEdit && docs?.length ? (await sb.storage.from('partner-docs').createSignedUrls(docs.map((d) => d.file_path), 600)).data || [] : [];
  const urlOf = Object.fromEntries(urls.map((u) => [u.path, u.signedUrl]));
  const back = `/admin/syndication/partner?kind=${kind}&id=${p.id}`;
  const today = todayNY(); const F = Object.fromEntries((funding || []).map((f) => [f.id, f]));
  const hidden = <><input type="hidden" name="kind_of" value={kind} /><input type="hidden" name="partner_id" value={p.id} /></>;

  let summary = null, history = null;
  if (kind === 'syndicator') {
    const [list, { data: parts }, { data: synds }, { data: brokers }, { data: contribs }, { data: payouts }] = await Promise.all([loadAll(sb), sb.from('participations').select('*'), sb.from('syndicators').select('*'), sb.from('brokers').select('*'),
      sb.from('contribution_payments').select('*').eq('syndicator_id', p.id).order('pay_date', { ascending: false }), sb.from('payouts').select('*').eq('syndicator_id', p.id).order('week_ending', { ascending: false })]);
    const { rows } = syndicationRows(list, parts || [], synds || [], brokers || []);
    const t = totalsBy(rows, 'syndicatorId')[p.id] || {};
    const cap = capitalOf(p.id, contribs || [], today), ppy = PPY[p.pay_freq] || 52;
    const returned = (contribs || []).filter((c) => c.kind === 'return_of_capital').reduce((s, c) => s + Math.abs(Number(c.amount)), 0);
    const expected = p.return_type === 'fixed_rate' ? cap * Number(p.return_rate || 0) / ppy : null, mgmt = cap * Number(p.mgmt_fee_pct || 0) / ppy;
    const paid = (payouts || []).filter((x) => x.status === 'paid').reduce((s, x) => s + Number(x.net), 0);
    summary = <div className="grid g6" style={{ margin: "14px 0" }}>
      <div className="card kpi"><div className="l">Capital committed</div><div className="v">{p.capital_commitment ? money(Number(p.capital_commitment)) : '—'}</div><div className="s">{p.capital_date ? 'since ' + D(p.capital_date) : ''}</div></div>
      <div className="card kpi"><div className="l">Capital in now</div><div className="v">{money(cap)}</div><div className="s">{returned ? money(returned) + ' returned' : 'contributions received'}{p.funding_account_id && F[p.funding_account_id] ? ' · held in ' + F[p.funding_account_id].name : ''}</div></div>
      <div className="card kpi"><div className="l">{p.return_type === 'fixed_rate' ? `Expected ${p.pay_freq} payment` : 'Funded into draws'}</div><div className="v">{p.return_type === 'fixed_rate' ? money(expected - mgmt) : money(t.contribution || 0)}</div>
        <div className="s">{p.return_type === 'fixed_rate' ? `${pc(p.return_rate)} a year${mgmt ? ', less ' + money(mgmt) + ' management fee' : ''}` : `${t.n || 0} draw shares · RTR outstanding ${money(t.outstanding || 0)}`}</div></div>
      <div className="card kpi"><div className="l">Paid to them</div><div className="v">{money(paid)}</div><div className="s">{cap > 0 ? (paid / cap).toFixed(2) + '× of capital in' : ''}</div></div></div>;
    history = <div className="grid g2">
      <div className="card"><h3>Contributions and capital</h3><table className="tight"><tbody>{(contribs || []).map((c) => <tr key={c.id}><td>{D(c.pay_date)}</td><td>{c.kind === 'return_of_capital' ? 'Returned' : 'Received'}</td><td className="num">{money(Math.abs(Number(c.amount)))}</td><td className="small">{[F[c.funding_account_id]?.name, c.ref, c.note].filter(Boolean).join(' · ')}</td></tr>)}
        {!contribs?.length && <tr><td className="empty">None yet. Record them on the Contributions tab.</td></tr>}</tbody></table></div>
      <div className="card"><h3>Payouts</h3><table className="tight"><tbody>{(payouts || []).slice(0, 40).map((x) => <tr key={x.id}><td>{D(x.week_ending)}</td><td className="num">{money(Number(x.net))}</td>
        <td className="small">{x.basis === 'fixed_rate' ? 'interest ' + money(Number(x.interest)) : [Number(x.fee) && 'fee ' + money(Number(x.fee)), Number(x.withheld) && 'withheld ' + money(Number(x.withheld))].filter(Boolean).join(' · ')}</td>
        <td>{x.status === 'paid' ? <span className="tag ok">Paid {D(x.paid_date)}</span> : <span className="tag warn">Draft</span>}</td></tr>)}
        {!payouts?.length && <tr><td className="empty">None yet.</td></tr>}</tbody></table></div></div>;
  } else {
    const [list, { data: parts }, { data: synds }, { data: brokers }, { data: bpays }] = await Promise.all([loadAll(sb), sb.from('participations').select('*'), sb.from('syndicators').select('*'), sb.from('brokers').select('*'),
      sb.from('broker_payments').select('*').eq('broker_id', p.id).order('created_at', { ascending: false })]);
    const { draws } = syndicationRows(list, parts || [], synds || [], brokers || []);
    const L = brokerLedger(draws, bpays || [], p.id);
    summary = <div className="grid g6" style={{ margin: "14px 0" }}>
      <div className="card kpi"><div className="l">Deals</div><div className="v">{new Set(L.rows.map((r) => r.a.id)).size}</div><div className="s">{L.rows.length} draws</div></div>
      <div className="card kpi"><div className="l">Upfront due</div><div className="v">{money(L.upfrontDue)}</div><div className="s">{pc(p.upfront_pct)} of each draw</div></div>
      <div className="card kpi"><div className="l">Trailing due</div><div className="v">{money(L.trailingDue)}</div><div className="s">{pc(p.trailing_pct)} of collections · {money(L.trailingPaid)} paid</div></div>
      <div className="card kpi"><div className="l">Charged back</div><div className="v">{money(L.chargedBack)}</div><div className="s"><Link href={`/admin/syndication?tab=brokers&broker=${p.id}`}>Commission ledger →</Link></div></div></div>;
    history = <div className="card"><h3>Payments</h3><table className="tight"><tbody>{(bpays || []).map((x) => <tr key={x.id}><td>{D(x.pay_date)}</td><td>{x.kind}</td><td className="num">{money(Number(x.amount))}</td><td className="small">{[x.ref, x.note, x.status !== 'done' && x.status].filter(Boolean).join(' · ')}</td></tr>)}
      {!bpays?.length && <tr><td className="empty">None yet.</td></tr>}</tbody></table></div>;
  }

  return (<>
    <div className="row"><div><h1>{p.name}</h1><div className="sub">{kind === 'broker' ? 'Broker' : 'Syndicator'}{[p.contact, p.email, p.phone].filter(Boolean).length ? ' · ' + [p.contact, p.email, p.phone].filter(Boolean).join(' · ') : ''}</div></div><span className="sp" />
      <Link className="btn s" href={`/admin/syndication?tab=${kind === 'broker' ? 'brokers' : 'syndicators'}`}>← All {kind === 'broker' ? 'brokers' : 'syndicators'}</Link>
      {profile.role === 'owner' && <form action={deletePartner} style={{ marginLeft: 6 }}><input type="hidden" name="kind" value={kind} /><input type="hidden" name="id" value={p.id} />
        <ConfirmButton className="btn s d" message={`Delete ${p.name}? Its deal shares, bank details, documents and portal login access are removed too. If money has already moved (paid payouts, contributions or commissions) the portal refuses and you can mark it inactive instead. This cannot be undone.`}>Delete</ConfirmButton></form>}</div>
    {q.err && <div className="msg err">{q.err}</div>}{q.ok && <div className="msg ok">{q.ok}</div>}
    {summary}

    {canEdit && <div className="card"><h3>{kind === 'broker' ? 'Details and commission' : 'Details, capital and return terms'}</h3>
      {kind === 'syndicator' ? <form action={saveSyndicator} className="f2"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={back} />
        <div><label>Name</label><input name="name" required defaultValue={p.name} /></div><div><label>Contact</label><input name="contact" defaultValue={p.contact || ''} /></div>
        <div><label>Email</label><input name="email" type="email" defaultValue={p.email || ''} /></div><div><label>Phone</label><input name="phone" defaultValue={p.phone || ''} /></div>
        <div><label>Original capital commitment</label><Money name="capital_commitment" defaultValue={p.capital_commitment ?? ''} /></div><div><label>Commitment date</label><input type="date" name="capital_date" defaultValue={p.capital_date || ''} /></div>
        <div><label>Capital sits in (our account)</label><select name="funding_account_id" defaultValue={p.funding_account_id || ''}><option value="">—</option>{(funding || []).map((f) => <option key={f.id} value={f.id}>{f.name}{f.last4 ? ' ••' + f.last4 : ''}</option>)}</select>
          <div className="sub small">Add accounts on the Contributions tab</div></div>
        <div><label>How they earn</label><select name="return_type" defaultValue={p.return_type}><option value="deal_share">Share of deal collections (per draw)</option><option value="fixed_rate">Fixed rate on capital (like interest)</option></select></div>
        <div><label>Fixed annual rate (fixed-rate only)</label><Pct name="return_rate" defaultValue={p.return_rate != null ? (Number(p.return_rate) * 100).toFixed(2) : ''} /></div>
        <div><label>Paid</label><select name="pay_freq" defaultValue={p.pay_freq}><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option></select></div>
        <div><label>Servicing fee % (deal share)</label><Pct name="fee_pct" defaultValue={(Number(p.fee_pct ?? 0.02) * 100).toFixed(2)} /><div className="sub small">Kept from what they collect</div></div>
        <div><label>Management fee (annual % of capital)</label><Pct name="mgmt_fee_pct" defaultValue={(Number(p.mgmt_fee_pct || 0) * 100).toFixed(2)} /><div className="sub small">Charged each pay period</div></div>
        <div><label>Funds their share of broker commission</label><select name="shares_comm" defaultValue={p.shares_comm === false ? 'no' : 'yes'}><option value="yes">Yes</option><option value="no">No: we carry their part</option></select></div>
        <div><label>Paid by</label><select name="payout_method" defaultValue={p.payout_method}><option value="ach">ACH</option><option value="wire">Wire</option><option value="check">Check</option></select></div>
        <div><label>Status</label><select name="active" defaultValue={p.active === false ? 'no' : 'yes'}><option value="yes">Active</option><option value="no">Inactive</option></select></div>
        <div style={{ gridColumn: '1 / -1' }}><label>Notes (terms, side letters)</label><input name="profile_notes" defaultValue={p.profile_notes || ''} /></div>
        <div><button className="btn p">Save</button></div></form>
      : <form action={saveBroker} className="f2"><input type="hidden" name="id" value={p.id} /><input type="hidden" name="back" value={back} />
        <div><label>Name</label><input name="name" required defaultValue={p.name} /></div><div><label>Contact</label><input name="contact" defaultValue={p.contact || ''} /></div>
        <div><label>Email</label><input name="email" type="email" defaultValue={p.email || ''} /></div><div><label>Phone</label><input name="phone" defaultValue={p.phone || ''} /></div>
        <div><label>Upfront commission %</label><Pct name="upfront_pct" defaultValue={(Number(p.upfront_pct || 0) * 100).toFixed(2)} /></div>
        <div><label>Trailing commission %</label><Pct name="trailing_pct" defaultValue={(Number(p.trailing_pct || 0) * 100).toFixed(2)} /></div>
        <div><label>Paid by</label><select name="payout_method" defaultValue={p.payout_method}><option value="ach">ACH</option><option value="wire">Wire</option><option value="check">Check</option></select></div>
        <div><label>Status</label><select name="active" defaultValue={p.active === false ? 'no' : 'yes'}><option value="yes">Active</option><option value="no">Inactive</option></select></div>
        <div style={{ alignSelf: 'end' }}><button className="btn p">Save</button></div></form>}</div>}

    <div className="grid g2">
      {bank && <div className="card" id="bank"><h3>Bank account (for ACH payouts)</h3>
        {b && <p className="small">{b.holder || '—'} · {b.bank_name || '—'} · routing <span className="mono">{b.routing}</span> · {b.acct_type} · account <RevealPartner bankId={b.id} last4={b.last4} />{b.verified ? ` · verified: ${b.verified}` : ''}</p>}
        <form action={savePartnerBank} className="f2" encType="multipart/form-data">{hidden}
          <div><label>Account holder</label><input name="holder" defaultValue={b?.holder || p.name} /></div><div><label>Bank</label><input name="bank_name" defaultValue={b?.bank_name || ''} /></div>
          <div><label>Routing number</label><input name="routing" inputMode="numeric" required defaultValue={b?.routing || ''} /></div>
          <div><label>Account number</label><input name="account_number" inputMode="numeric" autoComplete="off" placeholder={b ? 'Leave blank to keep ••' + b.last4 : ''} required={!b} /></div>
          <div><label>Type</label><select name="acct_type" defaultValue={b?.acct_type || 'checking'}><option value="checking">Checking</option><option value="savings">Savings</option></select></div>
          <div><label>Verified how</label><input name="verified" placeholder="e.g. voided check, call-back 12/15" defaultValue={b?.verified || ''} /></div>
          <div><label>Voided check (optional)</label><input type="file" name="check" accept="image/png,image/jpeg,image/webp,application/pdf" /></div>
          <div style={{ alignSelf: 'end' }}><button className="btn p">{b ? 'Save changes' : 'Save bank account'}</button></div></form>
        <div className="sub small">Full numbers show only to owner and accounting, and every view is logged.</div></div>}
      {canEdit && <div className="card"><h3>Documents</h3>
        <table className="tight"><tbody>{(docs || []).map((d) => <tr key={d.id}><td>{DOCS[d.kind]}</td><td>{urlOf[d.file_path] ? <a href={urlOf[d.file_path]} target="_blank" rel="noreferrer">{d.file_name || 'file'}</a> : d.file_name}</td><td className="small">{D(d.created_at.slice(0, 10))}</td>
          <td>{bank && <form action={deletePartnerDoc}>{hidden}<input type="hidden" name="doc_id" value={d.id} /><ConfirmButton className="btn s d" message="Delete this document?">Delete</ConfirmButton></form>}</td></tr>)}
          {!docs?.length && <tr><td className="empty">No documents yet.</td></tr>}</tbody></table>
        <form action={uploadPartnerDoc} className="row" style={{ gap: 6, marginTop: 8, alignItems: 'end' }} encType="multipart/form-data">{hidden}
          <div><label>Type</label><select name="doc_kind" style={{ width: 'auto' }}>{Object.entries(DOCS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label>File (PDF or photo)</label><input type="file" name="file" required accept="image/png,image/jpeg,image/webp,application/pdf" /></div><button className="btn">Upload</button></form></div>}
    </div>
    {history}
  </>);
}

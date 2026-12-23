import { DAYS } from '@/lib/engine.mjs';
import { Money, Pct, FreqTerms, Evergreen } from '@/app/inputs';

// Shared by "New account" and "Edit terms". `a` is an engine-shaped account, or empty for a new one.
export default function AccountFields({ a = {}, brands = [] }) {
  const isNew = !a.id;
  return (<>
    <label>Business name</label><input name="name" required defaultValue={a.name || ''} />
    <div className="f2">
      <div><label>Brand (company the customer deals with)</label><select name="brand" defaultValue={a.brand || 'trueline'}>
        {brands.filter((b) => b.active || b.code === a.brand).map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select></div>
      <div><label>Funder (who owns or participates)</label><input name="funder" placeholder="e.g. Fantastic Funding-Montium" defaultValue={a.funder || ''} /></div>
      <div><label>Contact name</label><input name="contact" defaultValue={a.contact || ''} /></div>
      <div><label>Email</label><input name="email" type="email" defaultValue={a.email || ''} /></div>
      <div><label>Business phone</label><input name="phone" type="tel" autoComplete="off" defaultValue={a.phone || ''} /></div>
      <div><label>Cell phone</label><input name="cell" type="tel" autoComplete="off" defaultValue={a.cell || ''} /></div>
      <div><label>Underwriter email (gets this deal's bounces)</label><input name="underwriter_email" type="email" placeholder="optional" defaultValue={a.underwriterEmail || ''} /></div>
      <div><label>Documents</label><select name="mode" defaultValue={a.mode || 'loan'}>
        <option value="loan">Loan (Master Business Line of Credit)</option><option value="mca">MCA (Master Purchase Agreement)</option></select></div>
      <div><label>Credit line</label><Money name="limit" required defaultValue={a.limit} /></div>
      <Evergreen evergreen={a.evergreen} expires={a.expires} />
    </div>
    <h3 style={{ marginTop: 18 }}>Business details</h3>
    <div className="f2">
      <div><label>Legal name</label><input name="legal_name" defaultValue={a.legalName || ''} /></div><div><label>DBA</label><input name="dba" defaultValue={a.dba || ''} /></div>
      <div><label>Federal tax ID (EIN)</label><input name="ein" placeholder="12-3456789" defaultValue={a.ein || ''} /></div>
      <div><label>Entity type</label><input name="entity_type" list="entity-types" defaultValue={a.entityType || ''} /><datalist id="entity-types">{['LLC', 'S Corp', 'C Corp', 'Corporation', 'Partnership', 'Sole proprietor', 'Non-profit'].map((x) => <option key={x} value={x} />)}</datalist></div>
      <div><label>Industry</label><input name="industry" defaultValue={a.industry || ''} /></div><div><label>Business started</label><input type="date" name="start_date" defaultValue={a.startDate || ''} /></div>
      <div style={{ gridColumn: '1 / -1' }}><label>Business address</label><input name="address" defaultValue={a.address || ''} /></div>
      <div><label>City</label><input name="city" defaultValue={a.city || ''} /></div>
      <div className="f2" style={{ gap: 8 }}><div><label>State</label><input name="state" maxLength={20} defaultValue={a.state || ''} /></div><div><label>ZIP</label><input name="zip" defaultValue={a.zip || ''} /></div></div>
      <div><label>Website</label><input name="website" defaultValue={a.website || ''} /></div>
      <div><label>Monthly revenue (stated)</label><Money name="monthly_revenue" defaultValue={a.monthlyRevenue ?? ''} /></div>
      <div><label>Amount requested</label><Money name="requested" defaultValue={a.requested ?? ''} /></div>
      <div><label>Master agreement dated</label><input type="date" name="agreement_date" defaultValue={a.agreementDate || ''} /></div>
    </div>
    <h3 style={{ marginTop: 18 }}>Owners</h3>
    <div className="sub small">Name, title, ownership and contact only. Don't enter SSNs or dates of birth here.</div>
    {[1, 2].map((i) => { const o = (a.owners || [])[i - 1] || {}; return <div className="f2" key={i} style={{ marginTop: 6 }}>
      <div><label>Owner {i} name</label><input name={`o${i}_name`} defaultValue={o.name || ''} /></div>
      <div className="f2" style={{ gap: 8 }}><div><label>Title</label><input name={`o${i}_title`} defaultValue={o.title || ''} /></div><div><label>Ownership %</label><input name={`o${i}_ownership`} inputMode="decimal" defaultValue={o.ownership ?? ''} /></div></div>
      <div><label>Email</label><input name={`o${i}_email`} type="email" defaultValue={o.email || ''} /></div><div><label>Cell</label><input name={`o${i}_cell`} type="tel" defaultValue={o.cell || ''} /></div>
      <div style={{ gridColumn: '1 / -1' }}><label>Home address</label><input name={`o${i}_address`} defaultValue={o.address || ''} /></div></div>; })}
    <h3 style={{ marginTop: 18 }}>Payments and default terms for each draw</h3>
    {!isNew && <div className="sub small">Changing these affects future draws only. Edit a past draw from its row on the account page.</div>}
    <div className="f2">
      <FreqTerms freq={a.payFreq || 'weekly'} payDay={a.payDay ?? 1} rate={a.defRate ?? 0.8952} term={a.defTerm ?? 36} locked={!isNew && a.draws?.length > 0} days={DAYS} />
      <div><label>Draw fee %</label><Pct name="fee" required defaultValue={((a.drawFeePct ?? 0.06) * 100).toFixed(2)} /></div>
      <div><label>Origination fee % (first draw)</label><Pct name="orig" defaultValue={((a.origPct ?? 0) * 100).toFixed(2)} /></div>
      <div><label>Returned payment fee</label><Money name="nsf" defaultValue={a.nsfFee ?? 35} /></div>
      <div><label>Early payoff discount %</label><Pct name="epd" defaultValue={((a.epd ?? 0) * 100).toFixed(2)} />
        <div className="sub small">Share of the unpaid interest/discount waived on payoff. 0% = full RTR owed.</div></div>
    </div>
  </>);
}

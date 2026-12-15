import { DAYS } from '@/lib/engine.mjs';
import { Money, Pct, RateTermFactor, Evergreen } from '@/app/inputs';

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
      <div><label>Documents</label><select name="mode" defaultValue={a.mode || 'loan'}>
        <option value="loan">Loan (Master Business Line of Credit)</option><option value="mca">MCA (Master Purchase Agreement)</option></select></div>
      <div><label>Credit line</label><Money name="limit" required defaultValue={a.limit} /></div>
      <div><label>Payment day</label><select name="pay_day" defaultValue={String(a.payDay ?? 1)}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
      <Evergreen evergreen={a.evergreen} expires={a.expires} />
    </div>
    <h3 style={{ marginTop: 18 }}>Default terms for each draw</h3>
    {!isNew && <div className="sub small">Changing these affects future draws only. Edit a past draw from its row on the account page.</div>}
    <div className="f2">
      <RateTermFactor rate={a.defRate ?? 0.8952} term={a.defTerm ?? 36} labels={{ rate: 'Annual interest rate %', term: 'Term (weeks)', factor: 'Factor rate (MCA)' }} />
      <div><label>Draw fee %</label><Pct name="fee" required defaultValue={((a.drawFeePct ?? 0.06) * 100).toFixed(2)} /></div>
      <div><label>Origination fee % (first draw)</label><Pct name="orig" defaultValue={((a.origPct ?? 0) * 100).toFixed(2)} /></div>
      <div><label>Returned payment fee</label><Money name="nsf" defaultValue={a.nsfFee ?? 35} /></div>
      <div><label>Early payoff discount %</label><Pct name="epd" defaultValue={((a.epd ?? 0) * 100).toFixed(2)} />
        <div className="sub small">Share of the unpaid interest/discount waived on payoff. 0% = full RTR owed.</div></div>
    </div>
  </>);
}

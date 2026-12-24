'use client';
import { useState } from 'react';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const plus = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// One form for all three letters. With a deal (accountId), the facts are filled from it and the letter can be filed under Documents.
export default function LetterForm({ brands, d = {}, accountId, deals }) {
  const [kind, setKind] = useState(d.kind || 'zbl');
  const [pick, setPick] = useState('');
  const filing = accountId || pick;
  const L = (t, el) => <div><label>{t}</label>{el}</div>;
  const inp = (name, def, type = 'text', ph) => <input name={name} type={type} defaultValue={def ?? ''} placeholder={ph} />;
  return (
    <form action="/admin/letters/pdf" method="post" target="_blank">
      {accountId && <input type="hidden" name="account_id" value={accountId} />}
      <div className="grid g6">
        {L('Letter', <select name="kind" value={kind} onChange={(e) => setKind(e.target.value)}><option value="zbl">Zero balance letter</option><option value="epo">Early payoff addendum</option><option value="payoff">Payoff letter</option></select>)}
        {L('Brand (letterhead)', <select name="brand" defaultValue={d.brand || 'trueline'}>{brands.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select>)}
        {L('Letter date', inp('date', today(), 'date'))}
        {L('Merchant legal name', inp('merchant', d.merchant))}
        {L('Agreement name', inp('agreement_name', d.agreementName, 'text', 'Merchant Agreement'))}
        {L('Agreement dated', inp('agreement_date', d.agreementDate, 'date'))}
      </div>
      {kind === 'epo' && <div className="grid g6" style={{ marginTop: 8 }}>
        {L('Purchase price', inp('price', d.price))}
        {L('Purchased amount (RTR)', inp('rtr', d.rtr))}
        {L('Specified %', inp('pct', d.pct, 'text', 'e.g. 15'))}
        {L('Payment amount', inp('pay', d.pay))}
        {L('Frequency', <select name="freq" defaultValue={d.freq || 'weekly'}><option value="daily">daily</option><option value="weekly">weekly</option></select>)}
        {L('Short name in letter', inp('short', d.short, 'text', 'e.g. OA'))}
        {[1, 2, 3].map((n) => <div key={n} style={{ display: 'contents' }}>
          {L(`Option ${n}: pay amount`, inp(`t${n}_amount`, n === 1 ? d.t1 : '', 'text', n === 1 ? '' : 'optional'))}
          {L(`within days`, inp(`t${n}_days`, n === 1 ? 30 : '', 'number'))}
        </div>)}
        {L('Days counted from', inp('from', today(), 'date'))}
      </div>}
      {kind === 'payoff' && <div className="grid g6" style={{ marginTop: 8 }}>
        {L('Remaining balance (blank: same as payoff)', inp('balance', ''))}
        {L('Payoff amount (discounted, if any)', inp('amount', d.payoff))}
        {L('Contact name (Orange; blank: the business)', inp('contact', ''))}
        {L('Good through', inp('good_through', plus(today(), 7), 'date'))}
        <div style={{ gridColumn: 'span 4' }}><label>Payment instructions (optional)</label><input name="instructions" placeholder="e.g. Wire to … or we will debit your account on file" /></div>
      </div>}
      <div className="row" style={{ marginTop: 8, gap: 12, alignItems: 'center' }}>
        {L('Signed by (optional)', inp('signer', '', 'text', 'Authorized Account Manager'))}
        {!accountId && deals?.length > 0 && L('File under a deal (optional)', <select name="account_id" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Don’t file it</option>{deals.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>)}
        {filing && <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" name="save" value="1" defaultChecked /> File it under this deal’s Documents</label>}
        {filing && <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" name="share" value="1" /> Merchant can see it</label>}
        <button className="btn">Create letter (opens PDF)</button>
      </div>
      <p className="sub small">The PDF opens in a new tab. Check it before sending. {kind === 'zbl' ? 'Only send a zero balance letter once the final payment has cleared.' : ''}</p>
    </form>
  );
}

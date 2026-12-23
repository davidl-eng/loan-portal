'use client';
import { useState } from 'react';
import { Money } from '@/app/inputs';
import { money } from '@/lib/fmt';

// Customer: tell us about a payment (wire, ACH they send, or ask us to debit them). Staff previews pass no action.
export default function PayRequest({ action, next, nextDate, pastDue, payoff, draws, instructions, today, word, disabled, pending }) {
  const [method, setMethod] = useState('ach_debit'), [purpose, setPurpose] = useState('scheduled');
  const amt = purpose === 'pastdue' ? pastDue : purpose === 'payoff' ? payoff : purpose === 'scheduled' ? next : null;
  const M = [['ach_debit', 'Debit my bank account by ACH'], ['ach_push', "I'll send an ACH payment"], ['wire', "I'll send a wire"]];
  return (<form action={action} className="card" style={{ marginTop: 16 }}>
    <h2>Make a {word}</h2>
    <div className="sub small">Tell us how you're paying. Our accounting and underwriting team is notified right away.</div>
    <label>How</label>
    {M.map(([v, l]) => <label key={v} className="small" style={{ display: 'block', fontWeight: 400 }}><input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} style={{ width: 'auto', marginRight: 6 }} />{l}</label>)}
    <div className="f2">
      <div><label>What it's for</label><select name="purpose" value={purpose} onChange={(e) => setPurpose(e.target.value)}>
        <option value="scheduled">Next scheduled {word}{next ? ` (${money(next)}${nextDate ? ` due ${nextDate}` : ''})` : ''}</option>
        {pastDue > 0.004 && <option value="pastdue">Past-due amount ({money(pastDue)})</option>}
        <option value="paydown">Extra paydown</option><option value="payoff">Pay off in full ({money(payoff)} today)</option></select></div>
      <div><label>Amount</label><Money key={purpose} name="amount" required defaultValue={amt ?? ''} /></div>
      <div><label>{method === 'ach_debit' ? 'Debit on' : 'Sending on'}</label><input type="date" name="date" min={today} defaultValue={today} required /></div>
      {purpose === 'paydown' && draws.filter((d) => d.owed > 0).length > 1 && <div><label>Apply to</label><select name="target"><option value="prorata">All draws with a balance, pro rata</option>
        {draws.map((d, i) => <option key={d.id} value={d.id} disabled={!(d.owed > 0)}>Draw #{d.n || i + 1} {d.owed > 0 ? `only (${money(d.owed)} owed)` : '· paid in full, $0 balance'}</option>)}</select></div>}
    </div>
    <label>Note (optional)</label><input name="note" maxLength={500} placeholder={method === 'wire' ? 'Wire reference or sending bank' : ''} />
    {method === 'ach_debit' && <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 8 }}><input type="checkbox" name="authorize" value="yes" required style={{ width: 'auto', marginRight: 6 }} />
      I authorize Trueline Capital to debit the bank account on file for this amount on or after the date above.</label>}
    {method !== 'ach_debit' && <div className="note small" style={{ marginTop: 8, whiteSpace: 'pre-wrap' }}>{instructions || 'We will email you our wire and ACH instructions. Always confirm them by phone before sending money.'}</div>}
    {payoff > 0 && purpose === 'payoff' && <div className="sub small" style={{ marginTop: 6 }}>Payoff figures change as payments clear. We'll confirm the exact amount before you send it.</div>}
    <button className="btn p" style={{ marginTop: 12 }} disabled={disabled}>{method === 'ach_debit' ? 'Request the debit' : 'Let us know'}</button>{disabled && <div className="sub small" style={{ marginTop: 4 }}>Staff preview: nothing is sent from here.</div>}
    {pending.length > 0 && <div className="sub small" style={{ marginTop: 10 }}>Waiting on our team: {pending.map((x) => `${money(x.amount)} on ${x.pay_date}`).join(', ')}</div>}
  </form>);
}

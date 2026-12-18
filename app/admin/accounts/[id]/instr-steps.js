'use client';
import { useState } from 'react';
import { Money } from '@/app/inputs';

// The debit instruction form: one or more steps saved together, e.g. "$25 on Monday, then from the other account $500 a day for ten days".
const HELP = { skip: 'No debit on these dates; later payments move back.', amount: 'Debit this amount on each payment date in the range (blank "through" = until further notice).',
  extra: 'An extra debit on one date (for example, re-debit a bounce).', account: 'Debits in this range come from the account you pick, then go back to the primary.' };
export default function InstrSteps({ action, accountId, banks, returned, bounce, today, back }) {
  const [steps, setSteps] = useState([{ kind: bounce ? 'extra' : 'skip' }]);
  const set = (i, k, v) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const bankSel = (i, required) => (<select name={`bank_${i}`} required={required} defaultValue="">
    <option value="">{required ? 'Pick an account' : 'Primary account'}</option>
    {banks.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</select>);
  return (<form action={action} style={{ marginTop: 10, maxWidth: 900 }}>
    <input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="steps" value={steps.length} />{back && <input type="hidden" name="back" value={back} />}
    {steps.map((st, i) => (<div key={i} className="card" style={{ padding: 10, marginBottom: 8, background: 'var(--soft, #f8fafc)' }}>
      <div className="row" style={{ justifyContent: 'space-between' }}><b>Step {i + 1}</b>
        {steps.length > 1 && <button type="button" className="btn s" onClick={() => setSteps((s) => s.filter((_, j) => j !== i))}>Remove step</button>}</div>
      <div className="grid g2" style={{ marginTop: 6 }}>
        <div><label>Instruction</label><select name={`kind_${i}`} value={st.kind} onChange={(e) => set(i, 'kind', e.target.value)}>
          <option value="skip">Skip payments</option><option value="amount">Change payment amount</option><option value="extra">One-time debit</option>
          <option value="account">Switch debit account</option></select><div className="sub small">{HELP[st.kind]}</div></div>
        <div><label>{st.kind === 'extra' ? 'Debit date' : 'From'}</label><input type="date" name={`start_${i}`} required defaultValue={today} /></div>
        {st.kind !== 'extra' && <div><label>Through <span className="sub small">{st.kind === 'skip' ? '(or a number of payments below)' : '(blank = until further notice)'}</span></label><input type="date" name={`end_${i}`} /></div>}
        {st.kind === 'skip' && <div><label>Or skip this many payments</label><input name={`count_${i}`} type="number" min="1" max="60" placeholder="e.g. 3" /></div>}
        {(st.kind === 'amount' || st.kind === 'extra') && <div><label>Amount</label><Money name={`amount_${i}`} required /></div>}
        {st.kind === 'account' && <div><label>Debit from</label>{bankSel(i, true)}</div>}
        {(st.kind === 'amount' || st.kind === 'extra') && banks.length > 1 && <div><label>From account</label>{bankSel(i, false)}</div>}
      </div>
      {st.kind === 'account' && banks.length < 2 && <div className="sub small" style={{ color: 'var(--bad, #b42318)' }}>This deal has one bank account. Accounting adds another under Bank accounts on the deal, then you can switch to it.</div>}
    </div>))}
    <button type="button" className="btn s" onClick={() => setSteps((s) => [...s, { kind: 'amount' }])}>+ Add another step</button>
    <div className="grid g2" style={{ marginTop: 10 }}>
      <div><label>About a bounce (optional)</label><select name="payment_id" defaultValue={bounce || ''}><option value="">—</option>{returned.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
      <div style={{ gridColumn: '1 / -1' }}><label>Reason / instruction as given</label><input name="note" required maxLength={500} placeholder="e.g. Merchant called: $25 Monday, then $500 a day for ten days from the payroll account" /></div>
      <div><button className="btn p">Save {steps.length === 1 ? 'instruction' : `all ${steps.length} steps`} and email accounting &amp; underwriting</button></div>
    </div>
  </form>);
}

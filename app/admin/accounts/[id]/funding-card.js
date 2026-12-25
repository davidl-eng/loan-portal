import { money, fdate } from '@/lib/fmt';
import { SPEEDS } from '@/lib/funding.mjs';
import { requestFunding } from '../../actions';

const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';

// Booked draws not funded yet: send each to accounting with how fast it goes out. Accounting is emailed.
export default function FundingCard({ a, c, canSend, hasBank }) {
  const open = a.draws.filter((d) => !d.disbursed);
  if (!open.length) return null;
  const what = (d) => (a.product === 'mca' ? 'Advance' : `Draw ${a.draws.indexOf(d) + 1}`);
  return (<div className="card" id="funding" style={{ marginTop: 12, borderLeft: '4px solid var(--warn, #b54708)' }}>
    <h2>Ready to fund?</h2>
    <div className="sub small">Send it to accounting with how fast it should go out. They get an email, and it shows in Accounting → Funding queue, ready for the NACHA file (or as a wire).</div>
    {!hasBank && <div className="err small" style={{ marginTop: 6 }}>No bank account on file yet: add it under Bank account &amp; voided check before funding.</div>}
    {open.map((d) => (<div key={d.id} style={{ borderTop: '1px solid var(--line, #e3e7ee)', marginTop: 10, paddingTop: 10 }}>
      <b>{what(d)}: {money(d.amount)}</b> <span className="sub small">dated {fdate(d.date)} · net to send {money(c.perDraw[d.id]?.net)}</span>
      {d.fundSpeed && <div className="small" style={{ marginTop: 4 }}><span className={'tag ' + (d.fundSpeed === 'wire' ? 'bad' : d.fundSpeed === 'now' ? 'warn' : 'b')}>{SPEEDS[d.fundSpeed].label}</span> sent to funding {when(d.fundAt)} by {d.fundBy}{d.fundNote ? ` · “${d.fundNote}”` : ''}{d.batchId ? ' · in an ACH file, waiting for the bank' : ''}</div>}
      {canSend && <form action={requestFunding} className="row" style={{ gap: 6, alignItems: 'flex-end', marginTop: 6, flexWrap: 'wrap' }}>
        <input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="draw_id" value={d.id} />
        <div><label className="small">How fast</label><select name="speed" defaultValue={d.fundSpeed || 'run'} style={{ width: 'auto' }}>{Object.entries(SPEEDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <div style={{ flex: 1, minWidth: 180 }}><label className="small">Note for accounting (optional)</label><input name="note" maxLength={300} placeholder="e.g. merchant needs it by 3 pm" /></div>
        <button className="btn s p">{d.fundSpeed ? 'Update & email accounting' : 'Send to funding'}</button>
      </form>}
    </div>))}
  </div>);
}

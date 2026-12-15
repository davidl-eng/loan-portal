import { abaOk } from '@/lib/ach.mjs';
import { saveBank } from '@/app/admin/accounting/actions';
import { RevealNumber } from '@/app/admin/accounting/client';

// Bank account and voided check for one deal. Owner and accounting only; the full number is never sent to the page
// unless "Show full number" is clicked, and that view is logged.
export default async function BankCard({ sb, accountId }) {
  const { data: b } = await sb.from('bank_accounts').select('id,holder,bank_name,routing,last4,acct_type,verified,voided_check_path').eq('account_id', accountId).eq('active', true).maybeSingle();
  let checkUrl = null;
  if (b?.voided_check_path) { const { data } = await sb.storage.from('voided-checks').createSignedUrl(b.voided_check_path, 300); checkUrl = data?.signedUrl; }
  const ok = b && abaOk(b.routing) && b.last4;
  return (<div className="card" id="bank"><h2>Bank account {ok ? <span className="tag ok">Ready for ACH</span> : <span className="tag bad">Not set up</span>}</h2>
    {b && <div className="preview" style={{ marginTop: 0 }}>
      <div><span>Bank</span><b>{b.bank_name || '—'}</b></div>
      <div><span>Account holder</span><b>{b.holder || '—'}</b></div>
      <div><span>Routing</span><b className="mono">{b.routing || '—'}</b></div>
      <div><span>Account</span><b><RevealNumber accountId={accountId} last4={b.last4} /></b></div>
      <div><span>Type</span><b>{b.acct_type}</b></div>
      <div><span>Verified by</span><b>{b.verified || '—'}</b></div>
      <div><span>Voided check</span><b>{checkUrl ? <a href={checkUrl} target="_blank" rel="noreferrer">Open (link valid 5 min)</a> : 'None uploaded'}</b></div>
    </div>}
    <details style={{ marginTop: 10 }}><summary className="small"><b>{b ? 'Edit bank account' : 'Add bank account'}</b></summary>
      <form action={saveBank} className="grid g2" style={{ marginTop: 10 }}>
        <input type="hidden" name="account_id" value={accountId} />
        <div><label>Bank name</label><input name="bank_name" defaultValue={b?.bank_name || ''} /></div>
        <div><label>Account holder</label><input name="holder" defaultValue={b?.holder || ''} /></div>
        <div><label>Routing number</label><input name="routing" inputMode="numeric" maxLength={9} defaultValue={b?.routing || ''} required /></div>
        <div><label>Account number</label><input name="account_number" autoComplete="off" placeholder={b?.last4 ? `•••• ${b.last4} (leave blank to keep)` : ''} required={!b?.last4} /></div>
        <div><label>Type</label><select name="acct_type" defaultValue={b?.acct_type || 'checking'}><option value="checking">Checking</option><option value="savings">Savings</option></select></div>
        <div><label>Verified by</label><input name="verified" defaultValue={b?.verified || ''} placeholder="e.g. voided check, bank letter, Plaid" /></div>
        <div style={{ gridColumn: '1 / -1' }}><label>Voided check (photo or PDF, under 10 MB)</label><input type="file" name="check" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" /></div>
        <div><button className="btn p">Save bank account</button></div>
      </form>
    </details>
  </div>);
}

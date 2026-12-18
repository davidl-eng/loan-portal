import { abaOk } from '@/lib/ach.mjs';
import { saveBank, setPrimaryBank, retireBank } from '@/app/admin/accounting/actions';
import { RevealNumber } from '@/app/admin/accounting/client';
import { ConfirmButton } from '@/app/inputs';

// Bank accounts and voided checks for one deal. Owner and accounting only; the full number is never sent to the page
// unless "Show full number" is clicked, and that view is logged. The primary account is debited unless a debit
// instruction names another of the deal's accounts.
function Fields({ b, accountId, which }) {
  return (<form action={saveBank} className="grid g2" style={{ marginTop: 10 }}>
    <input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="bank_id" value={which} />
    <div><label>Nickname <span className="sub small">(optional, e.g. "Operating", "Payroll")</span></label><input name="nickname" maxLength={40} defaultValue={b?.nickname || ''} /></div>
    <div><label>Bank name</label><input name="bank_name" defaultValue={b?.bank_name || ''} /></div>
    <div><label>Account holder</label><input name="holder" defaultValue={b?.holder || ''} /></div>
    <div><label>Routing number</label><input name="routing" inputMode="numeric" maxLength={9} defaultValue={b?.routing || ''} required /></div>
    <div><label>Account number</label><input name="account_number" autoComplete="off" placeholder={b?.last4 ? `•••• ${b.last4} (leave blank to keep)` : ''} required={!b?.last4} /></div>
    <div><label>Type</label><select name="acct_type" defaultValue={b?.acct_type || 'checking'}><option value="checking">Checking</option><option value="savings">Savings</option></select></div>
    <div><label>Verified by</label><input name="verified" defaultValue={b?.verified || ''} placeholder="e.g. voided check, bank letter, Plaid" /></div>
    <div style={{ gridColumn: '1 / -1' }}><label>Voided check (photo or PDF, under 4 MB)</label><input type="file" name="check" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" /></div>
    <div><button className="btn p">{which === 'new' ? 'Add this account' : 'Save bank account'}</button></div>
  </form>);
}

export default async function BankCard({ sb, accountId }) {
  const { data } = await sb.from('bank_accounts').select('id,holder,bank_name,routing,last4,acct_type,verified,voided_check_path,is_primary,nickname,created_at')
    .eq('account_id', accountId).eq('active', true).order('is_primary', { ascending: false }).order('created_at');
  const list = data || [];
  const urls = {};
  for (const b of list) if (b.voided_check_path) { const { data: u } = await sb.storage.from('voided-checks').createSignedUrl(b.voided_check_path, 300); urls[b.id] = u?.signedUrl; }
  const prim = list.find((b) => b.is_primary);
  const ok = prim && abaOk(prim.routing) && prim.last4;
  return (<div className="card" id="bank"><h2>Bank accounts {ok ? <span className="tag ok">Ready for ACH</span> : <span className="tag bad">Not set up</span>}</h2>
    {list.length > 1 && <div className="sub small">Debits come from the <b>primary</b> account unless a debit instruction switches them to another one for certain dates.</div>}
    {list.map((b) => <div key={b.id} className="preview" style={{ marginTop: 8 }}>
      <div><span>{b.is_primary ? <span className="tag ok">Primary</span> : <span className="tag">Other account</span>}</span><b>{b.nickname || ''}</b></div>
      <div><span>Bank</span><b>{b.bank_name || '—'}</b></div>
      <div><span>Account holder</span><b>{b.holder || '—'}</b></div>
      <div><span>Routing</span><b className="mono">{b.routing || '—'}</b></div>
      <div><span>Account</span><b><RevealNumber accountId={accountId} bankId={b.id} last4={b.last4} /></b></div>
      <div><span>Type</span><b>{b.acct_type}</b></div>
      <div><span>Verified by</span><b>{b.verified || '—'}</b></div>
      <div><span>Voided check</span><b>{urls[b.id] ? <a href={urls[b.id]} target="_blank" rel="noreferrer">Open (link valid 5 min)</a> : 'None uploaded'}</b></div>
      <div className="row" style={{ gap: 6, gridColumn: '1 / -1' }}>
        <details><summary className="small"><b>Edit</b></summary><Fields b={b} accountId={accountId} which={b.id} /></details>
        {!b.is_primary && <form action={setPrimaryBank}><input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="bank_id" value={b.id} /><button className="btn s">Make primary</button></form>}
        {!b.is_primary && <form action={retireBank}><input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="bank_id" value={b.id} /><ConfirmButton className="btn s d" message="Remove this account from the deal? It stays on record for past debits.">Remove</ConfirmButton></form>}
      </div>
    </div>)}
    <details style={{ marginTop: 10 }}><summary className="small"><b>{list.length ? 'Add another bank account' : 'Add bank account'}</b></summary>
      <Fields accountId={accountId} which={list.length ? 'new' : ''} /></details>
  </div>);
}

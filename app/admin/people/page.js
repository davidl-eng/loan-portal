import { redirect } from 'next/navigation';
import { staffOnly } from '../guard';
import Link from 'next/link';
import { invite, setAccess, resendLink, deleteLogin, setScope } from './actions';
import { CopyInviteLink } from './copy-link';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { ROLE_LABELS, TEMP_EMAIL_SENDER } from '@/lib/config';
import { fdate } from '@/lib/fmt';
import { ConfirmButton } from '@/app/inputs';
import RoleAccount from './role-account';

export const dynamic = 'force-dynamic';

export default async function People({ searchParams }) {
  const q = await searchParams;
  const { sb, profile: me } = await staffOnly();
  if (me.role !== 'owner') redirect('/admin');
  const [{ data: people }, { data: accounts }, { data: syndicators }, { data: brokers }, { data: brands }] = await Promise.all([
    sb.from('profiles').select('id,email,full_name,role,account_id,syndicator_id,broker_id,created_at,scope_products,scope_brands,no_auto_email').order('created_at'),
    sb.from('accounts').select('id,deal_id,name').order('deal_id'),
    sb.from('syndicators').select('id,name').order('name'), sb.from('brokers').select('id,name').order('name'),
    sb.from('brands').select('code,name').order('sort'),
  ]);
  const sN = Object.fromEntries((syndicators || []).map((x) => [x.id, x.name])), bN = Object.fromEntries((brokers || []).map((x) => [x.id, x.name]));
  // Whether each login has signed in yet (needs the server key; skipped if it is not set).
  const admin = supabaseAdmin(); let seen = {};
  if (admin) { const { data } = await admin.auth.admin.listUsers({ perPage: 1000 }); seen = Object.fromEntries((data?.users || []).map((u) => [u.id, u.last_sign_in_at])); }
  const acct = Object.fromEntries((accounts || []).map((a) => [a.id, a]));
  return (<>
    <h1>People &amp; access</h1>
    <div className="sub">Accounting, underwriting and servicing logins can be limited to a product (line of credit or MCA) and to certain brands under "Sees". Customers see only the account you link them to; syndicators and brokers see only their own deals.</div>
    {q.err && <div className="err card" style={{ marginTop: 12 }}>{q.err}</div>}
    {q.ok && <div className="note" style={{ marginTop: 12 }}>{q.ok}</div>}
    {TEMP_EMAIL_SENDER && <div className="card" style={{ marginTop: 12, borderColor: '#f5c26b', background: '#fef4e6' }}>
      <b>Temporary email sender.</b> Invitations currently come from a Retro Capital address. Invite staff for testing only; switch the sender to a Trueline address before inviting any customer (see the launch checklist).</div>}

    <form action={invite} className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      <h2>Invite someone</h2>
      <div className="f2">
        <div><label>Email</label><input name="email" type="email" required /></div>
        <div><label>Name</label><input name="full_name" /></div>
        <RoleAccount accounts={accounts || []} syndicators={syndicators || []} brokers={brokers || []} />
      </div>
      <div className="sub small" style={{ marginTop: 8 }}>They get an email with a link to choose a password.</div>
      <button className="btn p" style={{ marginTop: 14 }}>Send invitation</button>
    </form>

    <div className="card" style={{ marginTop: 16, overflowX: 'auto' }}><h2>Logins</h2>
      <table className="tight"><thead><tr><th>Email</th><th>Name</th><th>Access</th><th>Added</th><th>Signed in</th><th>Change access</th></tr></thead><tbody>
        {(people || []).map((p) => <tr key={p.id}>
          <td>{p.email}</td><td>{p.full_name || ''}</td>
          <td>{p.role ? ROLE_LABELS[p.role] || p.role : <span className="tag warn">No access</span>}
            {['accounting', 'underwriting', 'servicing'].includes(p.role) && <details className="small" style={{ marginTop: 4 }}><summary>Sees: {p.scope_products?.length === 1 ? (p.scope_products[0] === 'mca' ? 'MCA only' : 'Line of credit only') : 'Both products'} · {p.scope_brands?.length ? p.scope_brands.map((c) => (brands || []).find((b) => b.code === c)?.name || c).join(', ') : 'All brands'}</summary>
              <form action={setScope} style={{ marginTop: 6 }}><input type="hidden" name="profile_id" value={p.id} />
                <div><b>Products</b> {[['loc', 'Line of credit'], ['mca', 'MCA']].map(([v, l]) => <label key={v} style={{ display: 'inline-flex', gap: 4, marginRight: 10 }}><input type="checkbox" name="products" value={v} defaultChecked={!p.scope_products?.length || p.scope_products.includes(v)} style={{ width: 'auto' }} />{l}</label>)}</div>
                <div style={{ marginTop: 4 }}><b>Brands</b> <span className="sub">(none ticked = all)</span><div>{(brands || []).map((b) => <label key={b.code} style={{ display: 'inline-flex', gap: 4, marginRight: 10 }}><input type="checkbox" name="brands" value={b.code} defaultChecked={!!p.scope_brands?.includes(b.code)} style={{ width: 'auto' }} />{b.name}</label>)}</div></div>
                <div style={{ marginTop: 4 }}><label style={{ display: 'inline-flex', gap: 4 }}><input type="checkbox" name="no_auto_email" value="1" defaultChecked={!!p.no_auto_email} style={{ width: 'auto' }} />No automated emails (deal changes, bounce reports, customer requests)</label></div>
                <button className="btn s" style={{ marginTop: 6 }}>Save what they see</button></form></details>}
            {p.no_auto_email && <div className="sub small">No automated emails</div>}{p.role === 'syndicator' && <div className="sub small"><Link href={`/admin/syndication/partner?kind=syndicator&id=${p.syndicator_id}`}>{sN[p.syndicator_id]}</Link></div>}{p.role === 'broker' && <div className="sub small"><Link href={`/admin/syndication/partner?kind=broker&id=${p.broker_id}`}>{bN[p.broker_id]}</Link></div>}{p.role === 'customer' && acct[p.account_id] && <div className="sub small"><Link href={`/admin/accounts/${p.account_id}`}>{acct[p.account_id].deal_id} · {acct[p.account_id].name}</Link></div>}</td>
          <td>{fdate(p.created_at?.slice(0, 10))}</td>
          <td>{seen[p.id] ? fdate(seen[p.id].slice(0, 10)) : <span className="tag warn">Not yet</span>}
            {p.id !== me.id && <form action={resendLink} style={{ marginTop: 4 }}><input type="hidden" name="profile_id" value={p.id} />
              <button className="btn s">{seen[p.id] ? 'Send password reset' : 'Resend invitation'}</button></form>}
            {p.id !== me.id && <CopyInviteLink profileId={p.id} />}</td>
          <td>{p.id === me.id ? <span className="sub small">You</span> : <div className="row" style={{ gap: 6 }}>
            <form action={setAccess} className="row" style={{ gap: 6 }}><input type="hidden" name="profile_id" value={p.id} />
              <RoleAccount accounts={accounts || []} syndicators={syndicators || []} brokers={brokers || []} role={p.role} accountId={p.account_id} syndicatorId={p.syndicator_id} brokerId={p.broker_id} compact /><button className="btn s">Save</button></form>
            {p.role && <form action={setAccess}><input type="hidden" name="profile_id" value={p.id} />
              <ConfirmButton className="btn s d" message={`Remove all access for ${p.email}?`}>Remove access</ConfirmButton></form>}
            <form action={deleteLogin}><input type="hidden" name="profile_id" value={p.id} />
              <ConfirmButton className="btn s d" message={`Delete the login ${p.email}? They won't be able to sign in. To give access again you'd send a new invitation. This cannot be undone.`}>Delete login</ConfirmButton></form>
          </div>}</td>
        </tr>)}
      </tbody></table></div>
  </>);
}

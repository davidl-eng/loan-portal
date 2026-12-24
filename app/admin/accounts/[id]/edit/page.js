import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staffOnly } from '../../../guard';
import { loadOne, loadBrands } from '@/lib/data';
import { updateAccount } from '../../../actions';
import AccountFields from '../../../account-fields';

export const dynamic = 'force-dynamic';

export default async function EditAccount({ params, searchParams }) {
  const { id } = await params; const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const [r, brands, ssn] = await Promise.all([loadOne(sb, id), loadBrands(sb), sb.rpc('owner_ssn_last4', { acc: id })]);
  const canSsn = ['owner', 'accounting', 'underwriting'].includes(profile?.role);
  const last4 = Object.fromEntries((ssn.data || []).map((x) => [x.slot, x.last4]));
  if (!r) notFound();
  return (<>
    <Link className="back" href={`/admin/accounts/${id}`}>← {r.a.name}</Link>
    <h1>Edit account <span className="mono sub small">{r.a.dealId}</span></h1>
    {q.err && <div className="err">{q.err}</div>}
    <form action={updateAccount} className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      <input type="hidden" name="account_id" value={id} />
      <AccountFields a={r.a} brands={brands} ssn={{ can: canSsn, last4 }} />
      <button className="btn p" style={{ marginTop: 16 }}>Save changes</button>
    </form>
  </>);
}

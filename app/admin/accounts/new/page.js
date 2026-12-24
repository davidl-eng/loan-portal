import Link from 'next/link';
import { createAccount, createMca } from '../../actions';
import IntakeForm from './intake';
import { staffOnly } from '../../guard';
import { loadBrands } from '@/lib/data';
import { KINDS, kindsFor } from '@/lib/contracts.mjs';

export const dynamic = 'force-dynamic';

export default async function NewAccount({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const brands = await loadBrands(sb);
  const agreements = kindsFor(brands.map((b) => b.code)).filter((k) => k !== 'loan_confirmation').map((k) => [k, KINDS[k]]);
  if (q.product === 'mca') return (<>
    <Link className="back" href="/admin?p=mca">← MCA portfolio</Link>
    <h1>New MCA</h1>
    <div className="sub">A Deal ID (MCA-…) is assigned automatically. Pick a line of credit under Documents to set one up instead.</div>
    {q.err && <div className="err">{q.err}</div>}
    <IntakeForm brands={brands} action={createAccount} mcaAction={createMca} initialDocs="advance" canBank={['owner', 'accounting'].includes(profile?.role)} canSsn={['owner', 'accounting', 'underwriting'].includes(profile?.role)} agreements={agreements} />
  </>);
  return (<>
    <Link className="back" href="/admin">← Portfolio</Link>
    <h1>New account</h1>
    <div className="sub">A Deal ID (LOC-…, or MCA-… for a regular MCA) is assigned automatically.</div>
    {q.err && <div className="err">{q.err}</div>}
    <IntakeForm brands={brands} action={createAccount} mcaAction={createMca} canBank={['owner', 'accounting'].includes(profile?.role)} canSsn={['owner', 'accounting', 'underwriting'].includes(profile?.role)} agreements={agreements} />
  </>);
}

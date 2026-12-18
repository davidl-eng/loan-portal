import Link from 'next/link';
import { createAccount, createMca } from '../../actions';
import McaForm from './mca-form';
import IntakeForm from './intake';
import { staffOnly } from '../../guard';
import { loadBrands } from '@/lib/data';

export const dynamic = 'force-dynamic';

export default async function NewAccount({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const brands = await loadBrands(sb);
  if (q.product === 'mca') return (<>
    <Link className="back" href="/admin?p=mca">← MCA portfolio</Link>
    <h1>New MCA</h1>
    <div className="sub">A Deal ID (MCA-…) is assigned automatically.</div>
    {q.err && <div className="err">{q.err}</div>}
    <McaForm brands={brands} action={createMca} />
  </>);
  return (<>
    <Link className="back" href="/admin">← Portfolio</Link>
    <h1>New account</h1>
    <div className="sub">A Deal ID (LOC-…) is assigned automatically.</div>
    {q.err && <div className="err">{q.err}</div>}
    <IntakeForm brands={brands} action={createAccount} canBank={['owner', 'accounting'].includes(profile?.role)} />
  </>);
}

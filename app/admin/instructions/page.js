import { staffOnly } from '../guard';
import { loadAll } from '@/lib/data';
import ProductFilter, { productOf, onlyProduct } from '../product-filter';
import DealChanges from '../deal-changes';

export const dynamic = 'force-dynamic';

// Underwriting's one place for every deal modification: upcoming debits changed by instructions, and the permanent log.
export default async function DealChangesPage({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const P = productOf(q), list = onlyProduct(await loadAll(sb), P);
  const base = `/admin/instructions${P ? `?p=${P}` : ''}`;
  return (<>
    <h1>Deal changes</h1>
    <p className="sub">Skips, amount changes, one-time debits and account switches on every deal. Enter a change below; to cancel one, use Cancel on the deal's page.</p>
    <ProductFilter base="/admin/instructions" p={P} keep={q.who ? { who: q.who } : {}} />
    <DealChanges sb={sb} list={list} userId={profile.id} mine={q.who === 'mine'} base={base} days={10} q={q} canAdd={['owner', 'accounting', 'underwriting', 'servicing'].includes(profile.role)} />
  </>);
}

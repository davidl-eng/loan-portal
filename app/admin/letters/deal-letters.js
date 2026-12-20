import { loadBrands } from '@/lib/data';
import LetterForm from './letter-form';

// Letters section on a deal: facts filled from the deal.
export default async function DealLetters({ sb, a, c }) {
  const brands = (await loadBrands(sb)).filter((b) => b.active !== false);
  const draws = a.draws || [], last = draws[draws.length - 1];
  const r2 = (x) => (x == null ? '' : (Math.round(x * 100) / 100).toFixed(2));
  const d = { brand: a.brand, merchant: a.legalName || a.name, agreementDate: draws[0]?.date, agreementName: a.mode === 'mca' ? 'Merchant Agreement' : 'Business Line of Credit Agreement',
    price: r2(last?.amount), rtr: r2(last ? last.amount * (last.factor || 0) : null), pay: r2(last?.payAmt || c.weeklyNow), freq: a.payFreq === 'daily' ? 'daily' : 'weekly', payoff: r2(c.payoff), t1: r2(c.payoff) };
  return <LetterForm brands={brands} d={d} accountId={a.id} />;
}

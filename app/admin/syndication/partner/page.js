import { staffOnly } from '../../guard';
import { PartnerView } from './view';

export const dynamic = 'force-dynamic';

export default async function Partner({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  return PartnerView({ q, sb, profile });
}

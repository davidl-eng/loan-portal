import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staffOnly } from '../../../../guard';
import { money, fdate } from '@/lib/fmt';
import DrawConfirmDoc, { AcceptanceRecord } from '@/app/draw-confirm-doc';

export const dynamic = 'force-dynamic';

// Staff copy of the draw confirmation a customer accepted with a draw request.
export default async function DrawConfirmationCopy({ params }) {
  const { id, rid } = await params;
  const { sb } = await staffOnly();
  const { data: x } = await sb.from('requests').select('id,account_id,amount,status,req_date,confirmation').eq('id', rid).eq('account_id', id).maybeSingle();
  if (!x?.confirmation) notFound();
  return (<div style={{ maxWidth: 820 }}>
    <div className="row" style={{ justifyContent: 'space-between' }}><Link href={`/admin/accounts/${id}`} className="small">← Back to the deal</Link><span className="sub small">Print or save as PDF with Ctrl+P (⌘P on a Mac)</span></div>
    <h1 style={{ marginTop: 8 }}>{x.confirmation.kind === 'mca' ? 'Draw Confirmation' : 'Loan Confirmation'} {x.confirmation.number}</h1>
    <div className="sub">{money(x.amount)} requested {fdate(x.req_date)} · <span className={'tag' + (x.status === 'approved' ? ' ok' : '')}>{x.status}</span></div>
    <div className="card" style={{ marginTop: 12 }}><DrawConfirmDoc d={x.confirmation} signed /></div>
    <AcceptanceRecord x={x.confirmation} />
  </div>);
}

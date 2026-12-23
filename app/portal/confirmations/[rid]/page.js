import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import Header from '@/app/header';
import { whoami } from '@/lib/supabase/server';
import DrawConfirmDoc, { AcceptanceRecord } from '@/app/draw-confirm-doc';

export const dynamic = 'force-dynamic';

// The customer's own copy of a draw confirmation they accepted (the database only returns their own requests).
export default async function MyConfirmation({ params }) {
  const { rid } = await params;
  const { sb, user, profile } = await whoami();
  if (!user) redirect('/login');
  if (profile?.role !== 'customer') redirect('/');
  const { data: x } = await sb.from('requests').select('id,amount,status,confirmation').eq('id', rid).maybeSingle();
  if (!x?.confirmation) notFound();
  return (<><Header who={user.email} /><main style={{ maxWidth: 820 }}>
    <div className="row" style={{ justifyContent: 'space-between' }}><Link href="/portal" className="small">← Back to my account</Link><span className="sub small">Print or save as PDF with Ctrl+P (⌘P on a Mac)</span></div>
    <h1 style={{ marginTop: 8 }}>{x.confirmation.kind === 'mca' ? 'Draw Confirmation' : 'Loan Confirmation'} {x.confirmation.number}</h1>
    <div className="card" style={{ marginTop: 12 }}><DrawConfirmDoc d={x.confirmation} signed /></div>
    <AcceptanceRecord x={x.confirmation} />
  </main></>);
}

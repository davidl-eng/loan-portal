import { NextResponse } from 'next/server';
import { staffOnly } from '../../../guard';
import { previewContract } from '@/lib/intake-preview';

// New account, "Generate a new contract": the contract built from the form before the deal exists. Nothing is saved.
export async function POST(req) {
  const { sb, profile } = await staffOnly();
  const bad = (m) => new NextResponse(m, { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  if (!['owner', 'accounting', 'underwriting', 'servicing'].includes(profile?.role)) return bad('Your login can’t prepare contracts.');
  const r = await previewContract(sb, profile, await req.formData());
  if (r.err) return bad(r.err);
  const meta = encodeURIComponent(JSON.stringify({ title: r.title, notes: r.notes || [], others: r.others || [] }));
  return new NextResponse(r.bytes, { headers: { 'content-type': 'application/pdf', 'cache-control': 'no-store', 'x-preview': meta } });
}

'use server';
import { redirect } from 'next/navigation';
import { whoami } from '@/lib/supabase/server';

// Runs as the customer; the database only lets them add a pending request on their own account.
export async function requestDraw(fd) {
  const { sb, profile } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const amount = Number(String(fd.get('amount') || '').replace(/[$,\s]/g, ''));
  if (!(amount > 0)) redirect('/portal?err=Enter+an+amount');
  const { error } = await sb.from('requests').insert({ account_id: profile.account_id, kind: 'draw', amount, note: String(fd.get('note') || '').slice(0, 500) || null });
  redirect('/portal?' + new URLSearchParams(error ? { err: error.message } : { ok: 'Request sent. Our team will review it and confirm.' }));
}

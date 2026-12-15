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

export async function requestPaydown(fd) {
  const { sb, profile } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const amount = Number(fd.get('amount'));
  if (!(amount > 0)) redirect('/portal?err=Enter+an+amount');
  const effect = fd.get('effect') === 'shorten' ? 'keep the payment and finish sooner' : 'lower the weekly payment';
  const { error } = await sb.from('requests').insert({ account_id: profile.account_id, kind: 'paydown', amount, target: String(fd.get('target') || 'prorata').slice(0, 64), note: 'Wants to ' + effect });
  redirect('/portal?' + new URLSearchParams(error ? { err: error.message } : { ok: 'Paydown request sent. We will confirm the amount and how to pay.' }));
}

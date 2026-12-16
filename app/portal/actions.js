'use server';
import { redirect } from 'next/navigation';
import { whoami } from '@/lib/supabase/server';
import { notifyStaff } from '@/lib/notify';

async function tellStaff(sb, profile, subject, lines) {
  const { data: a } = await sb.from('accounts').select('name,deal_id').eq('id', profile.account_id).single();
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
  await notifyStaff(`${subject} · ${a?.deal_id || ''} ${a?.name || ''}`, [`${a?.name || 'A customer'} (${a?.deal_id || ''}):`, ...lines.filter(Boolean), `Requested by: ${profile.email || ''}`], `${site}/admin/accounts/${profile.account_id}`);
}

// Runs as the customer; the database only lets them add a pending request on their own account.
export async function requestDraw(fd) {
  const { sb, profile } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const amount = Number(String(fd.get('amount') || '').replace(/[$,\s]/g, ''));
  if (!(amount > 0)) redirect('/portal?err=Enter+an+amount');
  const { error } = await sb.from('requests').insert({ account_id: profile.account_id, kind: 'draw', amount, note: String(fd.get('note') || '').slice(0, 500) || null });
  if (!error) await tellStaff(sb, profile, `Draw request: $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, [`Asked for a draw of $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}.`, fd.get('note') ? `Note: ${String(fd.get('note')).slice(0, 500)}` : '']);
  redirect('/portal?' + new URLSearchParams(error ? { err: error.message } : { ok: 'Request sent. Our team will review it and confirm.' }));
}

export async function requestPaydown(fd) {
  const { sb, profile } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const amount = Number(fd.get('amount'));
  if (!(amount > 0)) redirect('/portal?err=Enter+an+amount');
  const effect = fd.get('effect') === 'shorten' ? 'keep the payment and finish sooner' : 'lower the weekly payment';
  const { error } = await sb.from('requests').insert({ account_id: profile.account_id, kind: 'paydown', amount, target: String(fd.get('target') || 'prorata').slice(0, 64), note: 'Wants to ' + effect });
  if (!error) await tellStaff(sb, profile, `Paydown request: $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, [`Asked to pay down $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} and ${effect}.`]);
  redirect('/portal?' + new URLSearchParams(error ? { err: error.message } : { ok: 'Paydown request sent. We will confirm the amount and how to pay.' }));
}

const METHOD = { wire: 'will send a wire', ach_push: 'will send an ACH payment', ach_debit: 'asked us to debit their bank account by ACH' };
const PURPOSE = { scheduled: 'scheduled payment', pastdue: 'past-due amount', paydown: 'extra paydown', payoff: 'full payoff' };
// Customer tells us about a payment. Saved as a pending request; accounting and underwriting are emailed.
export async function requestPayment(fd) {
  const { sb, profile } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const amount = Number(String(fd.get('amount') || '').replace(/[$,\s]/g, ''));
  const method = METHOD[fd.get('method')] ? fd.get('method') : null, purpose = PURPOSE[fd.get('purpose')] ? fd.get('purpose') : 'scheduled';
  const date = String(fd.get('date') || '');
  if (!(amount > 0) || !method || !/^\d{4}-\d{2}-\d{2}$/.test(date)) redirect('/portal?err=' + encodeURIComponent('Enter the amount, the date and how you are paying.'));
  if (fd.get('method') === 'ach_debit' && fd.get('authorize') !== 'yes') redirect('/portal?err=' + encodeURIComponent('Tick the box to authorize the debit.'));
  const note = String(fd.get('note') || '').slice(0, 500) || null, target = String(fd.get('target') || '').slice(0, 64) || null;
  const { error } = await sb.from('requests').insert({ account_id: profile.account_id, kind: 'payment', amount, method, pay_date: date, purpose, target, note });
  if (error) redirect('/portal?err=' + encodeURIComponent(error.message));
  const { data: a } = await sb.from('accounts').select('name,deal_id').eq('id', profile.account_id).single();
  const money = '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
  await notifyStaff(`Payment request: ${a?.deal_id || ''} ${a?.name || ''} ${money} (${method === 'wire' ? 'wire' : method === 'ach_push' ? 'ACH from client' : 'debit by ACH'})`,
    [`${a?.name || 'A customer'} (${a?.deal_id || ''}) ${METHOD[method]}.`, `Amount: ${money}`, `Date: ${date}`, `For: ${PURPOSE[purpose]}${target && target !== 'prorata' ? ' (one draw)' : ''}`, note ? `Note: ${note}` : '', `Requested by: ${profile.email || ''}`].filter(Boolean),
    `${site}/admin/accounts/${profile.account_id}`);
  redirect('/portal?' + new URLSearchParams({ ok: method === 'ach_debit' ? 'Debit request sent. We will confirm before the money is taken.' : 'Thanks. We have let our team know the payment is coming.' }));
}

// Client confirms a paydown offer we wrote up. Records how they'll pay, and a debit request if they want to be debited.
export async function acceptOffer(fd) {
  const { sb, profile } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const how = METHOD[fd.get('method')] ? fd.get('method') : null, oid = String(fd.get('offer_id') || '');
  if (!how) redirect('/portal?err=' + encodeURIComponent('Choose how you will pay.'));
  if (how === 'ach_debit' && fd.get('authorize') !== 'yes') redirect('/portal?err=' + encodeURIComponent('Tick the box to authorize the debit.'));
  const { data: o } = await sb.from('offers').select('*').eq('id', oid).maybeSingle();
  if (!o) redirect('/portal?err=' + encodeURIComponent('That offer is no longer available.'));
  const { error } = await sb.rpc('accept_offer', { oid, how });
  if (error) redirect('/portal?err=' + encodeURIComponent(error.message));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  await sb.from('requests').insert({ account_id: profile.account_id, kind: 'payment', amount: Number(o.cash_amount), method: how, pay_date: o.pay_by && o.pay_by > today ? o.pay_by : today,
    purpose: 'paydown', target: o.target, note: `Confirmed paydown offer${Number(o.discount) > 0 ? ` with a $${Number(o.discount).toFixed(2)} discount` : ''}` });
  const m = (x) => '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  await tellStaff(sb, profile, `Paydown offer confirmed: ${m(o.cash_amount)}`, [`Confirmed the paydown offer: pays ${m(o.cash_amount)}${o.pay_by ? ` by ${o.pay_by}` : ''}${Number(o.discount) > 0 ? `, discount ${m(o.discount)}` : ''}.`, `Paying by: ${METHOD[how].replace(/^asked us to /, '')}`]);
  redirect('/portal?' + new URLSearchParams({ ok: 'Thanks, your paydown is confirmed. We will apply the discount once your payment arrives.' }));
}

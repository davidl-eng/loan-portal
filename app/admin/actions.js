'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { staffOnly } from './guard';
import { loadOne } from '@/lib/data';
import { todayNY } from '@/lib/fmt';

// Every write runs as the signed-in staff member, so the database's access rules and audit log apply.
const n = (v) => { const x = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(x) ? x : NaN; };
const pctIn = (v) => n(v) / 100;
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const back = (id, msg) => redirect(`/admin/accounts/${id}?${new URLSearchParams(msg)}`);

export async function createAccount(fd) {
  const { sb } = await staffOnly();
  const row = {
    name: String(fd.get('name') || '').trim(), contact: fd.get('contact') || null, email: fd.get('email') || null,
    mode: fd.get('mode') === 'mca' ? 'mca' : 'loan', credit_limit: n(fd.get('limit')), pay_day: Number(fd.get('pay_day')),
    def_rate: pctIn(fd.get('rate')), def_term: Number(fd.get('term')), draw_fee_pct: pctIn(fd.get('fee')),
    orig_pct: pctIn(fd.get('orig') || 0), nsf_fee: n(fd.get('nsf') || 35), expires: fd.get('expires') || null,
  };
  if (!row.name || !(row.credit_limit > 0) || !(row.def_rate >= 0) || !(row.def_term > 0)) redirect('/admin/accounts/new?err=Check+the+name,+line,+rate+and+term');
  const { data, error } = await sb.from('accounts').insert(row).select('id').single();
  if (error) redirect('/admin/accounts/new?err=' + encodeURIComponent(error.message));
  redirect(`/admin/accounts/${data.id}`);
}

export async function addDraw(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id');
  const cur = await loadOne(sb, id);
  if (!cur) back(id, { err: 'Account not found' });
  const amount = n(fd.get('amount')), date = fd.get('date');
  if (!(amount > 0) || !isDate(date)) back(id, { err: 'Enter a draw amount and date' });
  if (cur.a.status !== 'active') back(id, { err: 'This account is ' + cur.a.status + '; draws are blocked' });
  if (amount > cur.c.available + 0.004) back(id, { err: `Draw is more than the available ${cur.c.available.toFixed(2)}` });
  const { error } = await sb.from('draws').insert({
    account_id: id, draw_date: date, amount, rate: fd.get('rate') ? pctIn(fd.get('rate')) : cur.a.defRate,
    term: Number(fd.get('term')) || cur.a.defTerm, fee_pct: fd.get('fee') !== '' && fd.get('fee') != null ? pctIn(fd.get('fee')) : cur.a.drawFeePct,
    note: fd.get('note') || null,
  });
  if (error) back(id, { err: error.message });
  revalidatePath(`/admin/accounts/${id}`); back(id, { ok: 'Draw added' });
}

export async function markDisbursed(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id');
  const { error } = await sb.from('draws').update({ disbursed: true, disbursed_ref: fd.get('ref') || null }).eq('id', fd.get('draw_id')).eq('account_id', id);
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Draw marked as funded' });
}

export async function addPayment(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id');
  const amount = n(fd.get('amount')), date = fd.get('date');
  if (!(amount > 0) || !isDate(date)) back(id, { err: 'Enter a payment amount and date' });
  const kind = fd.get('kind') === 'paydown' ? 'paydown' : 'regular';
  const status = ['pending', 'cleared'].includes(fd.get('status')) ? fd.get('status') : 'pending';
  const { error } = await sb.from('payments').insert({
    account_id: id, pay_date: date, amount, status, kind, method: fd.get('method') || 'ACH',
    target: kind === 'paydown' ? fd.get('target') || null : null, effect: kind === 'paydown' ? fd.get('effect') || null : null,
    ref: fd.get('ref') || null, clear_date: status === 'cleared' ? date : null,
  });
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Payment recorded' });
}

export async function setPaymentStatus(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id'), status = fd.get('status');
  if (!['cleared', 'returned', 'pending'].includes(status)) back(id, { err: 'Unknown status' });
  const today = todayNY();
  const patch = status === 'cleared' ? { status, clear_date: today, ret_code: null, ret_date: null }
    : status === 'returned' ? { status, ret_code: (fd.get('code') || 'R01').toUpperCase().slice(0, 3), ret_date: today }
    : { status, clear_date: null, ret_code: null, ret_date: null };
  const { error } = await sb.from('payments').update(patch).eq('id', fd.get('payment_id')).eq('account_id', id);
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Payment updated' });
}

export async function addFee(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id'), amount = n(fd.get('amount'));
  if (!(amount > 0) || !isDate(fd.get('date')) || !fd.get('desc')) back(id, { err: 'Enter a fee amount, date and description' });
  const { error } = await sb.from('fees').insert({ account_id: id, fee_date: fd.get('date'), amount, description: fd.get('desc') });
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Fee added' });
}

export async function setStatus(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id'), status = fd.get('status');
  if (!['active', 'frozen', 'closed'].includes(status)) back(id, { err: 'Unknown status' });
  const { error } = await sb.from('accounts').update({ status }).eq('id', id);
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Account is now ' + status });
}

export async function decideRequest(fd) {
  const { sb, user } = await staffOnly();
  const id = fd.get('account_id'), status = fd.get('decision') === 'approved' ? 'approved' : 'declined';
  const { error } = await sb.from('requests').update({ status, decided_by: user.id, decided_at: new Date().toISOString() })
    .eq('id', fd.get('request_id')).eq('account_id', id).eq('status', 'pending');
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Request ' + status + (status === 'approved' ? '. Add the draw or paydown below to post it.' : '') });
}


'use server';
import { makeContract, sendContractNow } from '@/lib/contract-make';
import { instructionEmail, regularOf, REASONS } from '@/lib/instrtext.mjs';
import { emailInstructionSet, sendEmail } from '@/lib/notify';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { staffOnly } from './guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { loadOne } from '@/lib/data';
import { todayNY } from '@/lib/fmt';
import { abaOk } from '@/lib/ach.mjs';
import { isBiz, nextBiz, d2n, n2d } from '@/lib/engine.mjs';
import { drawTerms } from '@/lib/drawconfirm.mjs';

// Every write runs as the signed-in staff member, so the database's access rules and audit log apply.
const n = (v) => { const x = Number(String(v ?? '').replace(/[$,%\s]/g, '')); return Number.isFinite(x) ? x : NaN; };
const pctIn = (v) => n(v) / 100;
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const back = (id, msg) => redirect(`/admin/accounts/${id}?${new URLSearchParams(msg)}`);
const MONEY = ['pay_date', 'amount', 'kind', 'method', 'target', 'effect'];
const same = (x, y) => String(x ?? '') === String(y ?? '');

function accountRow(fd) {
  const evergreen = fd.get('evergreen') === 'yes';
  return {
    name: String(fd.get('name') || '').trim(), contact: fd.get('contact') || null, email: fd.get('email') || null,
    phone: fd.get('phone') || null, cell: fd.get('cell') || null, underwriter_email: String(fd.get('underwriter_email') || '').trim().toLowerCase() || null,
    mode: fd.get('mode') === 'mca' ? 'mca' : 'loan', credit_limit: n(fd.get('limit')), pay_day: Number(fd.get('pay_day') ?? 1), pay_freq: fd.get('pay_freq') === 'daily' ? 'daily' : 'weekly',
    def_rate: pctIn(fd.get('rate')), def_term: Number(fd.get('term')), draw_fee_pct: pctIn(fd.get('fee')),
    orig_pct: pctIn(fd.get('orig') || 0), nsf_fee: n(fd.get('nsf') || 35), early_payoff_disc: pctIn(fd.get('epd') || 0),
    evergreen, expires: evergreen ? null : fd.get('expires') || null,
    brand: String(fd.get('brand') || 'trueline'), funder: String(fd.get('funder') || '').trim() || null,
    ...businessRow(fd),
  };
}
// Business details from the application. Owners: name, title, ownership %, email, cell, address (SSNs are saved apart: saveSsns).
function businessRow(fd) {
  const t = (k) => String(fd.get(k) || '').trim() || null;
  const owners = [1, 2].map((i) => ({ name: t(`o${i}_name`), title: t(`o${i}_title`), ownership: fd.get(`o${i}_ownership`) ? Number(String(fd.get(`o${i}_ownership`)).replace(/[^\d.]/g, '')) || null : null,
    email: t(`o${i}_email`), cell: t(`o${i}_cell`), address: t(`o${i}_address`) })).filter((o) => o.name);
  const ein = (t('ein') || '').replace(/\D/g, '');
  return { legal_name: t('legal_name'), dba: t('dba'), ein: ein.length === 9 ? ein.slice(0, 2) + '-' + ein.slice(2) : t('ein'), entity_type: t('entity_type'), industry: t('industry'),
    start_date: isDate(fd.get('start_date')) ? fd.get('start_date') : null, agreement_date: isDate(fd.get('agreement_date')) ? fd.get('agreement_date') : null, address: t('address'), city: t('city'), state: t('state'), zip: t('zip'), website: t('website'),
    monthly_revenue: fd.get('monthly_revenue') ? n(fd.get('monthly_revenue')) || null : null, requested: fd.get('requested') ? n(fd.get('requested')) || null : null, owners };
}

// What a new deal brings from its intake: the PDFs dropped on the form (application, background report, signed contract,
// already uploaded from the browser), cross-collateral entities read off a background report, and the contract's ACH account.
async function attachDocs(sb, w, id, fd) {
  const paths = fd.getAll('doc_path').map(String), names = fd.getAll('doc_name').map(String), kinds = fd.getAll('doc_kind').map(String);
  const docs = paths.map((p, i) => ({ account_id: id, kind: ['agreement', 'background', 'bank_statement'].includes(kinds[i]) ? kinds[i] : 'application', file_path: p, file_name: (names[i] || 'Document.pdf').slice(0, 120), uploaded_by: w.user.email }))
    .filter((d) => /^intake\/[\w.-]+$/.test(d.file_path));
  if (docs.length) await sb.from('account_docs').insert(docs);
  let list = []; try { list = JSON.parse(String(fd.get('cross_entities') || '[]')); } catch { list = []; }
  const seen = new Set(), s = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const ents = (Array.isArray(list) ? list : []).map((e) => ({ name: s(e?.name, 120), status: s(e?.status, 30), state: s(e?.state, 30), type: s(e?.type, 60) }))
    .filter((e) => e.name && !seen.has(e.name.toUpperCase()) && seen.add(e.name.toUpperCase())).slice(0, 40);
  const orgState = s(fd.get('org_state'), 40), source = fd.get('contract_source') === 'signed' ? 'signed' : 'portal';
  await sb.from('accounts').update({ contract_source: source, ...(ents.length ? { cross_entities: ents } : {}), ...(orgState ? { org_state: orgState } : {}) }).eq('id', id);
}
async function saveIntakeBank(sb, w, id, fd, notes) {
  // ACH bank account from the contract: owner or accounting only, same checks as the bank account form.
  if (fd.get('save_bank') && !fd.get('bank_skip') && ['owner', 'accounting'].includes(w.profile?.role)) {
    const cp = String(fd.get('check_path') || ''), checkPath = /^intake\/[\w-]+\.[a-z]{2,4}$/.test(cp) ? cp : null;
    if (!String(fd.get('bank_routing') || '').trim() && !String(fd.get('bank_account') || '').trim()) { if (checkPath) notes.push('Voided check saved, but no bank account was entered: add it on the deal.'); return; }
    const routing = String(fd.get('bank_routing') || '').replace(/\D/g, ''), num = String(fd.get('bank_account') || '').trim();
    if (abaOk(routing) && /^[0-9A-Za-z-]{2,17}$/.test(num)) {
      const r = await sb.from('bank_accounts').insert({ account_id: id, holder: String(fd.get('bank_holder') || '').trim() || null, bank_name: String(fd.get('bank_name') || '').trim() || null,
        routing, account_number: num, acct_type: fd.get('bank_type') === 'savings' ? 'savings' : 'checking', ...(checkPath ? { voided_check_path: checkPath, verified: 'voided check' } : {}) });
      if (r.error) notes.push('Bank account not saved: ' + r.error.message);
    } else notes.push('Bank account not saved: the routing or account number did not pass the checks.');
  }
}
const badAccount = (r) => !r.name || !(r.credit_limit > 0) || !(r.def_rate >= 0) || !(r.def_term > 0) || !(r.draw_fee_pct >= 0);

// New account, "Make the contract in the portal": generate the draft (and send it, if asked) as the deal is created.
// Returns a note for the deal page; the deal page's Contracts section shows the draft either way.
async function contractAtIntake(sb, w, id, drawId, fd) {
  const kind = String(fd.get('c_kind') || '');
  if (fd.get('contract_source') === 'signed' || !kind) return null;
  if (!['owner', 'accounting', 'underwriting', 'servicing'].includes(w.profile?.role)) return { err: 'Deal created. Your login can’t prepare contracts, so no draft was made.' };
  const g = (k, max = 120) => String(fd.get(k) || '').trim().slice(0, max);
  const signers = [1, 2].map((i) => ({ name: g(`c_s${i}_name`) || (i === 1 ? g('o1_name') || g('contact') : g('o2_name')), title: g(`c_s${i}_title`, 80) || g(`o${i}_title`, 80) || 'Owner',
    email: (g(`c_s${i}_email`) || g(`o${i}_email`) || (i === 1 ? g('email') : '')).toLowerCase() }));
  const r = await makeContract(sb, w.profile, id, { kind, date: g('c_date', 10), drawId, signers, orgState: g('org_state', 40) });
  if (r.err) return { err: 'Deal created, but the contract wasn’t made: ' + r.err + ' Fix it under Contracts below.' };
  if (!fd.get('c_send')) return { ok: `Deal created with a draft ${r.title}. Open it under Contracts to check, then click Send to client.${r.note}` };
  const s2 = await sendContractNow(sb, id, r.cid);
  return s2.err ? { err: `Deal created with a draft ${r.title}, but it wasn’t sent: ${s2.err}` } : { ok: `Deal created. ${r.title}: ${s2.msg}${r.note}` };
}

// Owners' SSNs go to their own locked table (audited), never into the deal's owner list.
async function saveSsns(sb, id, fd, notes) {
  for (const i of [1, 2]) {
    const v = String(fd.get(`o${i}_ssn`) || '').trim(), clear = !!fd.get(`o${i}_ssn_clear`);
    if (!v && !clear) continue;
    if (v && v.replace(/\D/g, '').length !== 9) { notes.push(`Owner ${i} SSN not saved: it needs 9 digits.`); continue; }
    const { error } = await sb.rpc('set_owner_ssn', { acc: id, owner_slot: i, value: clear && !v ? '' : v });
    if (error) notes.push(`Owner ${i} SSN not saved: ${/not allowed/.test(error.message) ? 'only owner, accounting or underwriting logins can save SSNs' : error.message}.`);
  }
}

export async function createAccount(fd) {
  const { sb } = await staffOnly();
  const row = accountRow(fd);
  if (badAccount(row)) redirect('/admin/accounts/new?err=Check+the+name,+line,+rate,+term+and+fee');
  const { data, error } = await sb.from('accounts').insert(row).select('id').single();
  if (error) redirect('/admin/accounts/new?err=' + encodeURIComponent(error.message));
  const w = await staffOnly(), notes = []; let intakeDraw = null;
  await attachDocs(sb, w, data.id, fd);
  // First draw from the loan confirmation, on the account's own terms.
  if (fd.get('first_draw')) {
    const amount = n(fd.get('draw_amount')), date = String(fd.get('draw_date') || '');
    if (amount > 0 && amount <= row.credit_limit + 0.004 && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const r = await sb.from('draws').insert({ account_id: data.id, draw_date: date, amount, rate: row.def_rate, term: row.def_term, fee_pct: row.draw_fee_pct, note: 'From the signed loan confirmation' }).select('id').single();
      if (r.error) notes.push('First draw not recorded: ' + r.error.message); else intakeDraw = r.data.id;
    } else notes.push('First draw not recorded: its amount or date did not fit the credit line.');
  }
  await saveIntakeBank(sb, w, data.id, fd, notes);
  await saveSsns(sb, data.id, fd, notes);
  const c = await contractAtIntake(sb, w, data.id, intakeDraw, fd);
  if (notes.length || c?.err) redirect(`/admin/accounts/${data.id}?${new URLSearchParams({ err: [...notes, c?.err].filter(Boolean).join(' ') })}#contracts`);
  redirect(`/admin/accounts/${data.id}${c?.ok ? '?' + new URLSearchParams({ ok: c.ok }) : ''}${fd.get('contract_source') === 'signed' ? '' : '#contracts'}`);   // a new deal opens on its contract step, unless already signed
}

export async function updateAccount(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id'), row = accountRow(fd);
  if (badAccount(row)) redirect(`/admin/accounts/${id}/edit?err=Check+the+name,+line,+rate,+term+and+fee`);
  const cur = await loadOne(sb, id);
  if (!cur) back(id, { err: 'Account not found' });
  if (row.pay_freq !== cur.a.payFreq && cur.a.draws.length) redirect(`/admin/accounts/${id}/edit?err=` + encodeURIComponent('Payment frequency can\'t change once the account has draws: it would rewrite every past payment date.'));
  if (row.credit_limit + 0.004 < cur.c.outstanding) redirect(`/admin/accounts/${id}/edit?err=` + encodeURIComponent('The line cannot be set below the outstanding principal of ' + cur.c.outstanding.toFixed(2)));
  const { error } = await sb.from('accounts').update(row).eq('id', id);
  if (error) redirect(`/admin/accounts/${id}/edit?err=` + encodeURIComponent(error.message));
  const notes = []; await saveSsns(sb, id, fd, notes);
  back(id, notes.length ? { err: 'Account updated, but: ' + notes.join(' ') } : { ok: 'Account updated. New default terms apply to future draws only.' });
}

export async function addDraw(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id');
  const cur = await loadOne(sb, id);
  if (!cur) back(id, { err: 'Account not found' });
  if (cur.a.product === 'mca') back(id, { err: 'An MCA is a single purchase and cannot be redrawn. Fund a new MCA (renewal) instead.' });
  const amount = n(fd.get('amount')), date = fd.get('date');
  if (!(amount > 0) || !isDate(date)) back(id, { err: 'Enter a draw amount and date' });
  if (cur.a.status !== 'active') back(id, { err: 'This account is ' + cur.a.status + '; draws are blocked' });
  if (amount > cur.c.available + 0.004) back(id, { err: `Draw is more than the available ${cur.c.available.toFixed(2)}` });
  const { error } = await sb.from('draws').insert({
    account_id: id, draw_date: date, amount, rate: String(fd.get('rate') || '').trim() ? pctIn(fd.get('rate')) : cur.a.defRate,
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
  if (fd.get('back') === 'funding') redirect('/admin/accounting?' + new URLSearchParams({ tab: 'funding', ...(error ? { err: error.message } : { ok: 'Marked funded.' }) }));
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Draw marked as funded' });
}

// Ticked draws win (one id, or ids joined by commas); otherwise a paydown uses the drop-down and a scheduled payment follows the schedule.
const pickTarget = (fd, kind) => {
  const ids = [...new Set(fd.getAll('draws').map(String).filter((x) => /^[0-9a-f-]{36}$/.test(x)))];
  if (ids.length) return ids.join(',');
  return kind === 'paydown' ? fd.get('target') || null : null;
};

export async function addPayment(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id');
  const amount = n(fd.get('amount')), date = fd.get('date');
  if (!(amount > 0) || !isDate(date)) back(id, { err: 'Enter a payment amount and date' });
  const kind = fd.get('kind') === 'paydown' ? 'paydown' : 'regular';
  const status = ['pending', 'cleared'].includes(fd.get('status')) ? fd.get('status') : 'pending';
  const { error } = await sb.from('payments').insert({
    account_id: id, pay_date: date, amount, status, kind, method: fd.get('method') || 'ACH',
    target: pickTarget(fd, kind), effect: kind === 'paydown' ? fd.get('effect') || null : null,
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
  const { data: req } = await sb.from('requests').select('*').eq('id', fd.get('request_id')).eq('account_id', id).eq('status', 'pending').maybeSingle();
  if (!req) back(id, { err: 'That request was already handled.' });
  if (status === 'approved' && req.confirmation?.offer && !req.confirmation?.signed) back(id, { err: 'The merchant has not confirmed this new money yet. Decline it to withdraw the offer.' });
  // An approved "debit me" request becomes a pending ACH payment, so it goes out in the next ACH file.
  let paymentId = null;
  if (status === 'approved' && req.kind === 'payment' && req.method === 'ach_debit') {
    const extra = ['paydown', 'payoff'].includes(req.purpose), date = req.pay_date && req.pay_date > todayNY() ? req.pay_date : todayNY();
    const { data: off } = await sb.from('offers').select('effect').eq('account_id', id).eq('status', 'accepted').eq('target', req.target || 'prorata').eq('cash_amount', req.amount).limit(1).maybeSingle();
    const { data: p, error } = await sb.from('payments').insert({ account_id: id, pay_date: date, amount: Number(req.amount), status: 'pending', kind: extra ? 'paydown' : 'regular', method: 'ACH',
      target: extra ? req.target || 'prorata' : null, effect: extra ? off?.effect || 'reamortize' : null, ref: off ? 'Paydown offer' : 'Customer request' }).select('id').single();
    if (error) back(id, { err: error.message });
    paymentId = p.id;
  }
  // An approved draw request becomes the draw itself, on the terms the merchant accepted. It isn't funded yet, so it waits
  // in Accounting → ACH as a credit and goes out in the next ACH file (marked funded when that file is sent).
  let drawNo = null, drawDate = null;
  if (status === 'approved' && req.kind === 'draw') {
    const cur = await loadOne(sb, id), amount = Number(req.amount);
    if (!cur || cur.a.status !== 'active') back(id, { err: 'This account is not active, so the draw cannot be added.' });
    if (amount > cur.c.available + 0.004) back(id, { err: `The draw is more than the ${cur.c.available.toFixed(2)} available now.` });
    const over = req.confirmation?.offer?.over || {}, t = req.confirmation?.terms || drawTerms(cur.a, amount, todayNY(), over);
    const byRate = !(Number(over.factor) >= 1) && cur.a.defRate > 0, soonest = n2d(nextBiz(d2n(todayNY())));
    drawDate = t.funding && t.funding > soonest ? t.funding : soonest;
    const { error: de } = await sb.from('draws').insert({ account_id: id, draw_date: drawDate, amount, term: Number(t.n) || cur.a.defTerm,
      rate: byRate ? cur.a.defRate : 0, factor: byRate ? null : Number(t.factor) || null, pay_amount: byRate ? null : Number(t.pay) || null,
      fee_pct: amount > 0 ? Math.round((Number(t.fee) || 0) / amount * 1e6) / 1e6 : 0,
      note: `From draw request${req.confirmation?.number ? ' ' + req.confirmation.number : ''}` });
    if (de) back(id, { err: de.message });
    drawNo = cur.a.draws.length + 1;
  }
  const { error } = await sb.from('requests').update({ status, decided_by: user.id, decided_at: new Date().toISOString(), payment_id: paymentId }).eq('id', req.id).eq('status', 'pending');
  if (error) back(id, { err: error.message });
  revalidatePath(`/admin/accounts/${id}`);
  // tell the merchant: draw approved (with what's sent and when) or not approved; sent after the page has answered
  if (req.kind === 'draw') after(async () => {
    const admin = supabaseAdmin(); if (!admin) return;
    const [{ data: logins }, r] = await Promise.all([admin.from('profiles').select('email').eq('account_id', id).eq('role', 'customer'), drawNo ? loadOne(admin, id) : null]);
    const to = (logins || []).map((p) => p.email).filter(Boolean); if (!to.length) return;
    const $ = (x) => '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const d = r?.a.draws.at(-1), net = d ? r.c.perDraw[d.id].net : 0, when = drawDate ? new Date(drawDate + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';
    const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
    const lines = drawNo ? [`Your draw request for ${$(req.amount)} has been approved.`, `We're sending ${$(net)}${Number(req.amount) - net > 0.004 ? ` (after the ${$(Number(req.amount) - net)} fee)` : ''} by ACH to your bank account on file, dated ${when}.`, 'ACH deposits usually show the same day; allow until the end of the next business day.', `You can see it any time in your portal: ${site}/portal`]
      : [`Your draw request for ${$(req.amount)} was not approved.`, 'Please contact us if you have any questions.'];
    await sendEmail({ to, subject: drawNo ? `Your draw of ${$(req.amount)} is approved` : 'About your draw request', text: lines.join('\n\n'), html: lines.map((l) => `<p>${l.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</p>`).join('') });
  });
  if (drawNo) back(id, { ok: `Draw #${drawNo} added for ${drawDate}. It's waiting to be funded: it shows in Accounting → Daily ACH file as a draw credit and goes out in the next ACH file.` });
  back(id, { ok: paymentId ? `Debit queued for ${req.pay_date && req.pay_date > todayNY() ? req.pay_date : 'today'}: it's a pending ACH payment and will be in the next ACH file.`
    : 'Request ' + (req.kind === 'payment' && status === 'approved' ? 'acknowledged. Record the payment when it arrives.' : status + (status === 'approved' ? '. Add the draw or paydown below to post it.' : '')) });
}


// ---------- corrections to history (every change is kept in the audit log) ----------
function drawRow(fd) {
  return { draw_date: fd.get('date'), amount: n(fd.get('amount')), rate: pctIn(fd.get('rate')), term: Number(fd.get('term')),
    fee_pct: pctIn(fd.get('fee')), note: fd.get('note') || null, disbursed: fd.get('disbursed') === 'yes', disbursed_ref: fd.get('ref') || null };
}

export async function updateDraw(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id'), did = fd.get('draw_id'), row = drawRow(fd);
  const editUrl = `/admin/accounts/${id}/draws/${did}`;
  if (!(row.amount > 0) || !isDate(row.draw_date) || !(row.rate >= 0) || !(row.term > 0) || !(row.fee_pct >= 0)) redirect(editUrl + '?err=Check+the+amount,+date,+rate,+term+and+fee');
  const cur = await loadOne(sb, id);
  if (!cur) back(id, { err: 'Account not found' });
  // Check the line limit with the corrected draw in place.
  const { compute } = await import('@/lib/engine.mjs');
  const trial = { ...cur.a, draws: cur.a.draws.map((d) => d.id === did ? { ...d, date: row.draw_date, amount: row.amount, rate: row.rate, term: row.term, feePct: row.fee_pct } : d) };
  const c = compute(trial, todayNY());
  if (c.outstanding > cur.a.limit + 0.004) redirect(editUrl + '?err=' + encodeURIComponent('That change would put the balance over the credit line.'));
  const { error } = await sb.from('draws').update(row).eq('id', did).eq('account_id', id);
  if (error) redirect(editUrl + '?err=' + encodeURIComponent(error.message));
  back(id, { ok: 'Draw updated' });
}

export async function deleteDraw(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id');
  const { error } = await sb.from('draws').delete().eq('id', fd.get('draw_id')).eq('account_id', id);
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Draw deleted' });
}

export async function updatePayment(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id'), pid = fd.get('payment_id');
  const editUrl = `/admin/accounts/${id}/payments/${pid}`;
  const status = ['pending', 'cleared', 'returned'].includes(fd.get('status')) ? fd.get('status') : 'pending';
  const kind = fd.get('kind') === 'paydown' ? 'paydown' : 'regular';
  const row = { pay_date: fd.get('date'), amount: n(fd.get('amount')), status, kind, method: fd.get('method') || 'ACH',
    target: pickTarget(fd, kind), effect: kind === 'paydown' ? fd.get('effect') || null : null,
    ref: fd.get('ref') || null, trace: fd.get('trace') || null, note: fd.get('note') || null,
    clear_date: status === 'cleared' ? fd.get('clear_date') || fd.get('date') : null,
    ret_code: status === 'returned' ? (fd.get('ret_code') || 'R01').toUpperCase().slice(0, 3) : null,
    ret_date: status === 'returned' ? fd.get('ret_date') || todayNY() : null };
  if (!(row.amount > 0) || !isDate(row.pay_date)) redirect(editUrl + '?err=Check+the+amount+and+date');
  const { data: cur } = await sb.from('payments').select('*').eq('id', pid).eq('account_id', id).maybeSingle();
  if (!cur) back(id, { err: 'Payment not found' });
  if (cur.status === 'reversed') redirect(editUrl + '?err=' + encodeURIComponent('This payment was reversed. It stays in the history as it was.'));
  if (cur.clear_date && status === 'returned') row.clear_date = cur.clear_date;   // keep when it cleared, so the bounce posts as an offset
  const base = { ...cur };
  if (cur.kind === 'paydown' && (!cur.target || !cur.effect)) {   // blank means the account's default
    const { data: acc } = await sb.from('accounts').select('paydown_target,paydown_effect').eq('id', id).single();
    base.target = cur.target || acc?.paydown_target; base.effect = cur.effect || acc?.paydown_effect;
  }
  const moneyChanged = MONEY.some((k) => !same(base[k], row[k]) && !(k === 'amount' && Number(base[k]) === Number(row[k])));
  if (moneyChanged && cur.method !== 'Discount' && (cur.status === 'cleared' || (cur.status === 'returned' && cur.clear_date))) {
    if (cur.status === 'returned') redirect(editUrl + '?err=' + encodeURIComponent('This payment cleared and then bounced, so its amount and date stay as they were. Record a new payment instead.'));
    // Correction: keep the original as reversed and record the corrected payment, both posted today.
    const today = todayNY(), reason = String(fd.get('reason') || '').trim() || 'Corrected';
    const { data: fix, error: e1 } = await sb.from('payments').insert({ ...row, account_id: id, corrects: pid, posted_on: today, batch_id: null,
      clear_date: row.status === 'cleared' ? cur.clear_date || row.pay_date : null, note: row.note }).select('id').single();
    if (e1) redirect(editUrl + '?err=' + encodeURIComponent(e1.message));
    const { error: e2 } = await sb.from('payments').update({ status: 'reversed', reversed_on: today, reversed_reason: reason }).eq('id', pid);
    if (e2) { await sb.from('payments').delete().eq('id', fix.id); redirect(editUrl + '?err=' + encodeURIComponent(e2.message)); }
    back(id, { ok: 'Correction recorded. The original payment stays in the history as reversed, and the corrected one posts today.' });
  }
  const { error } = await sb.from('payments').update(row).eq('id', pid).eq('account_id', id);
  if (error) redirect(editUrl + '?err=' + encodeURIComponent(error.message));
  back(id, { ok: 'Payment updated' });
}

export async function deletePayment(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id'), pid = fd.get('payment_id');
  const { data: cur } = await sb.from('payments').select('status,method,clear_date').eq('id', pid).eq('account_id', id).maybeSingle();
  if (!cur) back(id, { err: 'Payment not found' });
  if (cur.status === 'reversed') back(id, { err: 'This payment was already reversed.' });
  if (cur.method !== 'Discount' && cur.status === 'returned' && cur.clear_date) back(id, { err: 'This payment cleared and then bounced, so it stays in the history.' });
  if (cur.method !== 'Discount' && cur.status === 'cleared') {
    const { error } = await sb.from('payments').update({ status: 'reversed', reversed_on: todayNY(), reversed_reason: String(fd.get('reason') || '').trim() || 'Reversed' }).eq('id', pid);
    if (error) back(id, { err: error.message });
    back(id, { ok: 'Payment reversed. It stays in the history, with an offsetting entry today.' });
  }
  const { error } = await sb.from('payments').delete().eq('id', pid).eq('account_id', id);
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Payment deleted' });
}

export async function deleteFee(fd) {
  const { sb } = await staffOnly();
  const id = fd.get('account_id');
  const { error } = await sb.from('fees').delete().eq('id', fd.get('fee_id')).eq('account_id', id);
  if (error) back(id, { err: error.message });
  back(id, { ok: 'Fee deleted' });
}

export async function deleteDealDoc(fd) {
  const { sb } = await staffOnly(); const id = fd.get('account_id');
  const { data: d } = await sb.from('account_docs').select('file_path').eq('id', fd.get('doc_id')).eq('account_id', id).maybeSingle();
  if (d) { const s = await sb.storage.from('deal-docs').remove([d.file_path]); const r = await sb.from('account_docs').delete().eq('id', fd.get('doc_id'));
    if (r.error || s.error) back(id, { err: 'Only owner, accounting or underwriting can delete documents' }); }
  back(id, { ok: 'Document deleted' });
}

// Owner sets the internal minimum return the discount planner checks offers against.
export async function saveReturnTargets(fd) {
  const w = await staffOnly(); const id = fd.get('account_id');
  if (w.profile?.role !== 'owner') back(id, { err: 'Only the owner can change the minimum return.' });
  const mm = n(fd.get('min_multiple')), ma = n(fd.get('min_annual')) / 100;
  if (!(mm >= 1 && mm < 10) || !(ma >= 0 && ma < 20)) back(id, { err: 'Minimum multiple must be 1 or more; annualized return 0% or more.' });
  const { error } = await w.sb.from('return_targets').update({ min_multiple: mm, min_annual: ma, updated_at: new Date().toISOString(), updated_by: w.user.email }).eq('id', 1);
  back(id, error ? { err: error.message } : { ok: 'Minimum return saved.' });
}

// ---------- paydown offers agreed with the client ----------
export async function createOffer(fd) {
  const { sb, user, profile } = await staffOnly(); const id = fd.get('account_id');
  if (!['owner', 'accounting', 'underwriting', 'servicing'].includes(profile.role)) back(id, { err: 'Not allowed' });
  const cash = n(fd.get('cash')), disc = n(fd.get('discount') || 0), payBy = String(fd.get('pay_by') || '') || null;
  if (!(cash > 0) || !(disc >= 0) || (payBy && !isDate(payBy))) back(id, { err: 'Enter what the client pays (and the discount, if any).' });
  const cur = await loadOne(sb, id); const target = String(fd.get('target') || 'prorata');
  if (target !== 'prorata' && !cur.a.draws.some((d) => d.id === target)) back(id, { err: 'Pick a draw' });
  const owed = target === 'prorata' ? cur.c.remaining : cur.c.perDraw[target].remaining, fin = target === 'prorata' ? cur.a.draws.reduce((t, d) => t + cur.c.perDraw[d.id].finDue, 0) : cur.c.perDraw[target].finDue;
  if (disc > fin + 0.01) back(id, { err: `The discount can't be more than the unpaid finance charge (${fin.toFixed(2)}).` });
  if (cash + disc > owed + 0.01) back(id, { err: `Payment plus discount is more than what's owed (${owed.toFixed(2)}).` });
  const { error } = await sb.from('offers').insert({ account_id: id, target, cash_amount: cash, discount: disc, effect: fd.get('effect') === 'shorten' ? 'shorten' : 'reamortize', pay_by: payBy,
    note: String(fd.get('note') || '').slice(0, 500) || null, created_by: user.email });
  back(id, error ? { err: error.message } : { ok: 'Offer saved. The client sees it in their portal and can confirm it.' });
}
export async function cancelOffer(fd) {
  const { sb } = await staffOnly(); const id = fd.get('account_id');
  const { error } = await sb.from('offers').update({ status: 'cancelled' }).eq('id', fd.get('offer_id')).eq('account_id', id).in('status', ['offered', 'accepted']);
  back(id, error ? { err: error.message } : { ok: 'Offer withdrawn.' });
}
// Once the client's money has arrived: post the discount as a credit (no cash) on the agreed draw, applied the agreed way.
export async function applyOffer(fd) {
  const { sb } = await staffOnly(); const id = fd.get('account_id');
  const { data: o } = await sb.from('offers').select('*').eq('id', fd.get('offer_id')).eq('account_id', id).in('status', ['offered', 'accepted']).maybeSingle();
  if (!o) back(id, { err: 'That offer was already applied or withdrawn.' });
  let pid = null;
  if (Number(o.discount) > 0) {
    // dated the same day as the client's paydown if it's already recorded, so the discount comes off first
    const { data: cashP } = await sb.from('payments').select('pay_date').eq('account_id', id).eq('kind', 'paydown').neq('method', 'Discount').neq('status', 'returned').eq('amount', o.cash_amount).order('pay_date', { ascending: false }).limit(1).maybeSingle();
    const dd = cashP?.pay_date || todayNY();
    const { data: p, error } = await sb.from('payments').insert({ account_id: id, pay_date: dd, amount: Number(o.discount), status: 'cleared', clear_date: dd, kind: 'paydown', method: 'Discount',
      target: o.target, effect: 'discount', ref: 'Paydown offer', note: 'Agreed discount' }).select('id').single();
    if (error) back(id, { err: error.message });
    pid = p.id;
  }
  const { error } = await sb.from('offers').update({ status: 'applied', applied_at: new Date().toISOString(), discount_payment_id: pid }).eq('id', o.id);
  back(id, error ? { err: error.message } : { ok: `Offer applied${pid ? `: ${Number(o.discount).toFixed(2)} discount credited` : ''}. Make sure the client's payment is recorded as a paydown on the same draw.` });
}

// Undo the last step on an offer: applied -> confirmed (removes the discount credit), withdrawn -> back, confirmed -> waiting on the client.
export async function undoOffer(fd) {
  const { sb } = await staffOnly(); const id = fd.get('account_id');
  const { data: o } = await sb.from('offers').select('*').eq('id', fd.get('offer_id')).eq('account_id', id).maybeSingle();
  if (!o) back(id, { err: 'Offer not found' });
  let patch, msg;
  if (o.status === 'applied') {
    if (o.discount_payment_id) { const { error } = await sb.from('payments').delete().eq('id', o.discount_payment_id).eq('method', 'Discount'); if (error) back(id, { err: error.message }); }
    patch = { status: o.accepted_at ? 'accepted' : 'offered', applied_at: null, discount_payment_id: null }; msg = 'Undone: the discount credit was removed and the offer is open again.';
  } else if (o.status === 'cancelled') { patch = { status: o.accepted_at ? 'accepted' : 'offered' }; msg = 'Undone: the offer is back and the client can see it again.'; }
  else if (o.status === 'accepted') { patch = { status: 'offered', accepted_at: null, accepted_by: null, accept_method: null }; msg = 'Undone: the offer is waiting on the client to confirm again. Their payment request (if any) is still listed under Customer requests.'; }
  else back(id, { err: 'Nothing to undo on that offer.' });
  const { error } = await sb.from('offers').update(patch).eq('id', o.id);
  back(id, error ? { err: error.message } : { ok: msg });
}

// Undo an approve/decline on a customer request. A debit it queued is removed too, unless it's already in an ACH file.
export async function undoRequest(fd) {
  const { sb } = await staffOnly(); const id = fd.get('account_id');
  const { data: q } = await sb.from('requests').select('*').eq('id', fd.get('request_id')).eq('account_id', id).neq('status', 'pending').maybeSingle();
  if (!q) back(id, { err: 'Nothing to undo on that request.' });
  if (q.payment_id) {
    const { data: p } = await sb.from('payments').select('id,status,batch_id').eq('id', q.payment_id).maybeSingle();
    if (p && (p.batch_id || p.status !== 'pending')) back(id, { err: 'The debit from this request is already in an ACH file (or has cleared). Void the batch or edit the payment instead.' });
    if (p) { const { error } = await sb.from('payments').delete().eq('id', p.id); if (error) back(id, { err: error.message }); }
  }
  const { error } = await sb.from('requests').update({ status: 'pending', decided_by: null, decided_at: null, payment_id: null }).eq('id', q.id);
  back(id, error ? { err: error.message } : { ok: `Undone: the request is waiting again${q.payment_id ? ' and the queued debit was removed' : ''}.` });
}

// ---------- debit instructions (permanent; see migration 0022) ----------
const INSTR_ROLES = ['owner', 'accounting', 'underwriting', 'servicing'];
export async function addInstruction(fd) {
  const { sb, profile } = await staffOnly();
  const id = fd.get('account_id'), to = (m) => redirect(`/admin/accounts/${id}?${new URLSearchParams(m)}#instructions`);
  if (!INSTR_ROLES.includes(profile.role)) to({ err: 'Only owner, accounting, underwriting or servicing can give debit instructions' });
  const kind = fd.get('kind'), start = fd.get('start'), note = String(fd.get('note') || '').trim().slice(0, 500);
  let end = fd.get('end') || null; const amount = n(fd.get('amount')), count = Number(fd.get('count') || 0);
  if (!['skip', 'amount', 'extra'].includes(kind)) to({ err: 'Pick an instruction' });
  if (!isDate(start)) to({ err: 'Enter the date it starts (or the debit date)' });
  if (!note) to({ err: 'Write the reason or the instruction as it was given' });
  if (end && !isDate(end)) to({ err: 'Bad through date' });
  if (end && end < start) to({ err: 'The through date is before the start date' });
  if (kind === 'skip' && !end) {
    if (count > 0) { // the count-th payment date from the start, on the schedule as it stands
      const r = await loadOne(sb, id); const ds = [...new Set(r.c.inst.map((i) => i.date).filter((d) => d >= start))].sort();
      if (!ds.length) to({ err: 'No payments are scheduled from that date' }); end = ds[Math.min(count, ds.length) - 1];
    } else end = start;
  }
  if (['amount', 'extra'].includes(kind) && !(amount > 0)) to({ err: 'Enter the amount' });
  if (kind === 'extra') end = null;
  const row = { account_id: id, kind, start_date: start, end_date: end, amount: ['amount', 'extra'].includes(kind) ? Math.round(amount * 100) / 100 : null,
    payment_id: fd.get('payment_id') || null, note, requested_by: profile.id };
  const { error } = await sb.from('debit_instructions').insert(row);
  if (error) to({ err: error.message });
  revalidatePath(`/admin/accounts/${id}`);
  to({ ok: kind === 'skip' ? `Payments skipped ${start}${end !== start ? ` to ${end}` : ''}; the schedule and the debit list are updated` : kind === 'amount' ? 'Payment amount changed; the schedule and the debit list are updated' : `One-time debit added for ${start}` });
}
// Several steps entered together (e.g. "$25 tomorrow, then $500 a day for ten days from the other account"): all are
// checked first, then saved as one set, and accounting and underwriting get one email listing them.
export async function addInstructionSet(fd) {
  const { sb, profile } = await staffOnly();
  const id = fd.get('account_id'), bk = String(fd.get('back') || ''), board = /^\/admin\/(instructions|accounting)(\?[\w=&-]*)?$/.test(bk) ? bk : '';
  const to = (m) => redirect(board ? `${board}${board.includes('?') ? '&' : '?'}${new URLSearchParams({ ...(m.err ? { deal: id } : {}), ...m })}#changes`
    : `/admin/accounts/${id}?${new URLSearchParams(m)}#instructions`);
  if (!INSTR_ROLES.includes(profile.role)) to({ err: 'Only owner, accounting, underwriting or servicing can give debit instructions' });
  const reason = String(fd.get('reason') || ''), details = String(fd.get('details') || '').trim().slice(0, 120);
  if (!REASONS.includes(reason)) to({ err: 'Pick a reason from the list' });
  const note = details ? `${reason} – ${details}` : reason;
  const N = Math.min(12, Number(fd.get('steps') || 0)); if (!(N > 0)) to({ err: 'Add at least one step' });
  const { data: banks } = await sb.from('account_bank_display').select('id,bank_name,last4,nickname,is_primary').eq('account_id', id);
  const bankIds = new Set((banks || []).map((b) => b.id)); let sched = null; const rows = [];
  for (let i = 0; i < N; i++) {
    const g = (k) => fd.get(`${k}_${i}`), L = `Step ${i + 1}: `;
    const kind = g('kind'); if (!kind) continue;
    if (!['skip', 'amount', 'extra', 'account', 'resume'].includes(kind)) to({ err: L + 'pick what to do' });
    let start = g('start'); let end = g('end') || null; const amount = n(g('amount')), how = g('how') || 'one', bank = g('bank') || null;
    const count = how === 'count' ? Number(g('count') || 0) : how === 'one' ? 1 : 0;
    if (!isDate(start)) to({ err: L + 'enter the date it starts (or the debit date)' });
    if (end && (!isDate(end) || end < start)) to({ err: L + 'the through date is before the start date' });
    if (bank && !bankIds.has(bank)) to({ err: L + 'that bank account is not on this deal' });
    if (kind === 'account' && !bank) to({ err: L + 'pick the account to debit from' });
    if (['skip', 'amount', 'account'].includes(kind)) {
      if (!['one', 'count', 'date', 'open'].includes(how)) to({ err: L + 'pick for how long' });
      if (how === 'date' && !end) to({ err: L + 'pick the through date' });
      if (how === 'open') end = null;
      if (count > 0) {   // the next N payment dates on the schedule as it stands
        if (!(count <= 60)) to({ err: L + 'pick the number of payments' });
        sched ||= (await loadOne(sb, id)).c; const ds = [...new Set(sched.inst.map((x) => x.date).filter((d) => d >= start))].sort();
        if (!ds.length) to({ err: L + 'no payments are scheduled from that date' });
        start = ds[0]; end = ds[Math.min(count, ds.length) - 1];
      }
    } else end = null;
    if (['amount', 'extra'].includes(kind) && !(amount > 0)) to({ err: L + 'enter the amount' });
    if (kind === 'extra' && !isBiz(d2n(start))) to({ err: L + `${start} is a weekend or bank holiday; the next business day is ${n2d(nextBiz(d2n(start)))}` });
    rows.push({ account_id: id, kind, start_date: start, end_date: end, amount: ['amount', 'extra'].includes(kind) ? Math.round(amount * 100) / 100 : null,
      bank_account_id: ['skip', 'resume'].includes(kind) ? null : bank, payment_id: fd.get('payment_id') || null, note, requested_by: profile.id });
  }
  if (!rows.length) to({ err: 'Add at least one step' });
  const set_id = crypto.randomUUID();
  const { error } = await sb.from('debit_instructions').insert(rows.map((r) => ({ ...r, set_id })));
  if (error) to({ err: error.message });
  const { data: acc } = await sb.from('accounts').select('deal_id,name,underwriter_email').eq('id', id).single();
  const label = Object.fromEntries((banks || []).map((b) => [b.id, `${b.nickname ? b.nickname + ' · ' : ''}${b.bank_name || 'Bank'} ••${b.last4 || '??'}${b.is_primary ? ' (primary)' : ''}`]));
  let bounce = '';
  if (rows[0].payment_id) { const { data: p } = await sb.from('payments').select('pay_date,amount,ret_code').eq('id', rows[0].payment_id).maybeSingle(); if (p) bounce = `${p.pay_date} $${Number(p.amount).toFixed(2)} ${p.ret_code || 'returned'}`; }
  const ctx = regularOf((await loadOne(sb, id)).a, todayNY());
  const m = instructionEmail({ ctx, dealId: acc?.deal_id, name: acc?.name, steps: rows, bank: label, by: profile.email, note, bounce,
    when: new Date().toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }), link: `https://portal.trueline.capital/admin/accounts/${id}#instructions` });
  const r = await emailInstructionSet({ ...m, extra: [acc?.underwriter_email], only: fd.get('pick_emails') ? fd.getAll('to_email') : null });
  revalidatePath(`/admin/accounts/${id}`);
  to({ ok: `${rows.length} step${rows.length === 1 ? '' : 's'} saved; the schedule and the debit list are updated. ${r.sent ? `Emailed ${r.n} ${r.n === 1 ? 'person' : 'people'}.` : `Email not sent: ${r.why}.`}` });
}
export async function cancelInstruction(fd) {
  const { sb, profile } = await staffOnly();
  const id = fd.get('account_id'), to = (m) => redirect(`/admin/accounts/${id}?${new URLSearchParams(m)}#instructions`);
  if (!INSTR_ROLES.includes(profile.role)) to({ err: 'Only owner, accounting, underwriting or servicing can cancel debit instructions' });
  const note = String(fd.get('note') || '').trim().slice(0, 500); if (!note) to({ err: 'Say why it is cancelled' });
  const { error } = await sb.from('debit_instructions').insert({ account_id: id, kind: 'cancel', cancels: fd.get('id'), note, requested_by: profile.id });
  if (error) to({ err: error.message });
  revalidatePath(`/admin/accounts/${id}`); to({ ok: 'Instruction cancelled; the schedule is back as if it had not been given' });
}

// New MCA: one purchase with a factor and a fixed daily or weekly remittance. Stored as an account (product 'mca')
// with a single draw; the line equals the purchase price, so it can never be redrawn.
export async function createMca(fd) {
  const { sb } = await staffOnly();
  const bad = (m) => redirect('/admin/accounts/new?product=mca&err=' + encodeURIComponent(m));
  const amount = n(fd.get('amount')), factor = n(fd.get('factor')), pay = n(fd.get('pay_amount')), date = String(fd.get('funded') || '');
  const name = String(fd.get('name') || '').trim();
  if (!name) bad('Enter the business name.');
  if (!(amount > 0) || !(factor >= 1 && factor <= 3) || !(pay > 0) || !isDate(date)) bad('Check the purchase price, factor (1.00 to 3.00), remittance and funded date.');
  const rtr = Math.round(amount * factor * 100) / 100, count = Math.ceil(rtr / pay - 1e-9);
  if (count > 2000) bad('The remittance is too small for that purchased amount.');
  const fee = pctIn(fd.get('fee') || 0);
  if (!(fee >= 0 && fee < 0.5)) bad('Check the fee %.');
  const row = { ...businessRow(fd), name, contact: fd.get('contact') || null, email: fd.get('email') || null, phone: fd.get('phone') || null, cell: fd.get('cell') || null,
    underwriter_email: String(fd.get('underwriter_email') || '').trim().toLowerCase() || null, product: 'mca', mode: 'mca', credit_limit: amount,
    pay_day: Number(fd.get('pay_day') ?? 1), pay_freq: fd.get('pay_freq') === 'weekly' ? 'weekly' : 'daily', def_rate: 0, def_term: count, draw_fee_pct: fee,
    orig_pct: 0, nsf_fee: n(fd.get('nsf') || 35), early_payoff_disc: 0, evergreen: false, expires: null,
    brand: String(fd.get('brand') || 'trueline'), funder: String(fd.get('funder') || '').trim() || null };
  const { data, error } = await sb.from('accounts').insert(row).select('id').single();
  if (error) bad(error.message);
  const r = await sb.from('draws').insert({ account_id: data.id, draw_date: date, amount, rate: 0, term: count, fee_pct: fee, factor, pay_amount: pay, note: 'MCA purchase' }).select('id').single();
  if (r.error) back(data.id, { err: 'Deal created but the purchase was not recorded: ' + r.error.message });
  const w = await staffOnly(), notes = [], intakeDraw = r.data.id;
  await attachDocs(sb, w, data.id, fd);
  await saveIntakeBank(sb, w, data.id, fd, notes);
  await saveSsns(sb, data.id, fd, notes);
  const c = await contractAtIntake(sb, w, data.id, intakeDraw, fd);
  if (notes.length || c?.err) redirect(`/admin/accounts/${data.id}?${new URLSearchParams({ err: [...notes, c?.err].filter(Boolean).join(' ') })}#contracts`);
  redirect(`/admin/accounts/${data.id}${c?.ok ? '?' + new URLSearchParams({ ok: c.ok }) : ''}${fd.get('contract_source') === 'signed' ? '' : '#contracts'}`);   // a new deal opens on its contract step, unless already signed
}

// Fills a deal's blank merchant details from what was read off its application / signed agreement (fill-entity.js).
// Only blank fields change; only business and owner contact details are accepted (never SSN, birth date or ID numbers).
const ENTITY_KEYS = ['legal_name', 'dba', 'ein', 'entity_type', 'industry', 'start_date', 'address', 'city', 'state', 'zip', 'website', 'monthly_revenue'];
export async function fillEntity(fd) {
  const { sb } = await staffOnly(); const id = String(fd.get('account_id') || '');
  let d; try { d = JSON.parse(String(fd.get('data') || '{}')); } catch { back(id, { err: 'Could not read the details.' }); }
  const { data: acc } = await sb.from('accounts').select(ENTITY_KEYS.join(',') + ',owners').eq('id', id).single();
  if (!acc) back(id, { err: 'Deal not found.' });
  const row = {}, s = (v, m = 160) => String(v ?? '').trim().slice(0, m);
  for (const k of ENTITY_KEYS) {
    const v = d.fields?.[k]; if (v == null || v === '' || (acc[k] != null && acc[k] !== '')) continue;
    if (k === 'monthly_revenue') { const x = n(v); if (x > 0) row[k] = x; }
    else if (k === 'start_date') { if (isDate(v)) row[k] = v; }
    else row[k] = s(v);
  }
  if (!(acc.owners || []).length && Array.isArray(d.owners) && d.owners.length)
    row.owners = d.owners.slice(0, 2).filter((o) => o?.name).map((o) => ({ name: s(o.name, 100), title: s(o.title, 80) || null, ownership: Number(o.ownership) || null,
      email: s(o.email, 120) || null, cell: s(o.cell, 40) || null, address: s(o.address, 200) || null }));
  if (!Object.keys(row).length) back(id, { ok: 'Nothing to fill: those fields already have details.' });
  const { error } = await sb.from('accounts').update(row).eq('id', id);
  revalidatePath(`/admin/accounts/${id}`);
  back(id, error ? { err: error.message } : { ok: `Filled ${Object.keys(row).length} merchant detail${Object.keys(row).length === 1 ? '' : 's'} from the documents on file.` });
}

// Underwriting chooses which deal documents the merchant can open on their screen.
// Saves which of a deal's documents the merchant can see, all at once. The page then offers Undo (the previous state).
export async function saveDocSharing(fd) {
  const { sb, profile } = await staffOnly(); const id = String(fd.get('account_id') || '');
  if (!['owner', 'accounting', 'underwriting'].includes(profile.role)) back(id, { err: 'Only owner, accounting or underwriting can change what the merchant sees.' });
  const ids = fd.getAll('ids').map(String), on = new Set(fd.getAll('on').map(String));
  const { data: cur } = await sb.from('account_docs').select('id,shared').eq('account_id', id).in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
  const show = (cur || []).filter((d) => on.has(d.id) && !d.shared).map((d) => d.id), hide = (cur || []).filter((d) => !on.has(d.id) && d.shared).map((d) => d.id);
  for (const [list, v] of [[show, true], [hide, false]]) if (list.length) { const { error } = await sb.from('account_docs').update({ shared: v }).eq('account_id', id).in('id', list); if (error) back(id, { err: error.message }); }
  revalidatePath(`/admin/accounts/${id}`);
  const was = (cur || []).filter((d) => d.shared).map((d) => d.id);
  const msg = [show.length && `${show.length} now visible to the merchant`, hide.length && `${hide.length} hidden`].filter(Boolean).join(', ') || 'No changes';
  redirect(`/admin/accounts/${id}?${new URLSearchParams(fd.get('is_undo') ? { ok: 'Undone.' } : { undo_ids: (cur || []).map((d) => d.id).join(','), undo_on: was.join(','), undo_msg: msg })}#docs-fold`);
}

// New money from underwriting: the draw confirmation is filled in from the deal (with any factor, payments or fee set here)
// and waits on the merchant's screen for them to confirm. It then shows as a normal draw request to approve.
export async function sendNewMoney(fd) {
  const { sb, profile } = await staffOnly(); const id = String(fd.get('account_id') || '');
  if (!['owner', 'accounting', 'underwriting'].includes(profile.role)) back(id, { err: 'Only owner, accounting or underwriting can send new money.' });
  const amount = Math.round(n(fd.get('amount')) * 100) / 100;
  if (!(amount > 0)) back(id, { err: 'Enter the amount.' });
  const r = await loadOne(sb, id); if (!r) back(id, { err: 'Deal not found.' });
  if (r.a.status !== 'active') back(id, { err: 'The deal is not active.' });
  if (amount > r.c.available + 0.004) back(id, { err: `That is more than the ${r.c.available.toFixed(2)} available on the line.` });
  const over = {}; const f = n(fd.get('factor')), k = Number(fd.get('payments')), fee = fd.get('fee');
  if (f >= 1) over.factor = f; if (k > 0) over.n = Math.round(k); if (fee != null && String(fee).trim() !== '' && pctIn(fee) >= 0) over.feePct = pctIn(fee);
  const { drawConfirmation } = await import('@/lib/drawconfirm.mjs');
  const doc = drawConfirmation(r.a, r.c, { amount, today: todayNY(), over });
  const note = String(fd.get('note') || '').slice(0, 500) || null;
  const { error } = await sb.from('requests').insert({ account_id: id, kind: 'draw', amount, note, confirmation: { ...doc, offer: { amount, over, by: profile.email, at: new Date().toISOString() } } });
  if (error) back(id, { err: error.message });
  const { emailPeople } = await import('@/lib/notify');
  const { data: logins } = await sb.from('profiles').select('email').eq('account_id', id).eq('role', 'customer');
  const to = [...new Set([...(logins || []).map((x) => x.email), r.a.email].filter(Boolean))];
  const m = (x) => '$' + x.toLocaleString('en-US', { minimumFractionDigits: 2 });
  let mailed = false;
  if (to.length) { try { await emailPeople(to, `New ${doc.kind === 'mca' ? 'draw' : 'loan'} ready to confirm: ${m(amount)}`, [`Trueline Capital has a new ${doc.kind === 'mca' ? 'draw' : 'loan'} of ${m(amount)} ready for you.`,
    `You'd ${doc.kind === 'mca' ? 'have' : 'receive'} ${m(doc.terms.net)}${doc.kind === 'mca' ? ' funded to your account' : ''} after fees, and your ${doc.terms.freq} ${doc.kind === 'mca' ? 'remittance' : 'payment'} would be ${m(doc.total)} in total.`,
    'Sign in to read the confirmation and confirm it.'], process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital', 'Review and confirm'); mailed = true; } catch { mailed = false; } }
  revalidatePath(`/admin/accounts/${id}`);
  back(id, { ok: `Sent ${m(amount)} to the merchant to confirm (${doc.kind === 'mca' ? 'Draw' : 'Loan'} Confirmation ${doc.number}).${mailed ? ` Emailed ${to.length === 1 ? to[0] : to.length + ' addresses'}.` : ' No email went out: tell the merchant to sign in.'}` });
}

// ---------- more funding for an existing client (renewal offers) ----------
// kind 'available': a note that they're eligible; 'terms': a renewal with amount, factor or rate, payments and payoff.
// Optionally makes the renewal contract pre-filled (MCA), and emails the client and any ticked brokers.
export async function createRenewal(fd) {
  const w = await staffOnly(), { sb, profile } = w;
  const id = String(fd.get('account_id') || '');
  if (!['owner', 'accounting', 'underwriting', 'servicing'].includes(profile?.role)) back(id, { err: 'Your login can’t make offers.' });
  const r = await loadOne(sb, id); if (!r) back(id, { err: 'Account not found' });
  const { a, c } = r, mca = a.product === 'mca';
  const kind = fd.get('kind') === 'terms' ? 'terms' : 'available';
  const expires = isDate(fd.get('expires')) ? String(fd.get('expires')) : null;
  const note = String(fd.get('note') || '').trim().slice(0, 1000) || null;
  const { renewalTerms } = await import('@/lib/renewal.mjs');
  let t = null;
  if (kind === 'terms') {
    t = renewalTerms({ amount: n(fd.get('amount')), factor: n(fd.get('factor')), rate: pctIn(fd.get('rate')), payments: n(fd.get('payments')), payAmount: n(fd.get('pay_amount')),
      feePct: pctIn(fd.get('fee') || 0), payoff: fd.get('pay_off') ? c.payoff : 0, mca });
    if (!t || !(t.factor >= 1) || !(t.payments > 0) || !(t.pay > 0)) back(id, { err: 'Check the offer: amount, ' + (mca ? 'factor' : 'rate') + ' and number of payments (or the payment).' });
    if (t.net < 0) back(id, { err: 'The new amount doesn’t cover the payoff and fee.' });
  }
  // brokers to tell: ticked ones on this deal with an email
  const ticked = fd.getAll('broker').map(String);
  const { data: brs } = ticked.length ? await sb.from('brokers').select('id,name,email').in('id', ticked) : { data: [] };
  const brokerEmails = (brs || []).map((b) => b.email).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e || ''));
  const row = { account_id: id, kind, expires, note, broker_emails: brokerEmails, created_by: profile.email, pay_freq: a.payFreq,
    ...(t ? { amount: t.amount, factor: mca ? t.factor : null, rate: mca ? null : pctIn(fd.get('rate')), payments: t.payments, pay_amount: t.pay, payoff: t.payoff, fee: t.fee, net: t.net } : {}) };
  const notes = [];
  // the renewal contract, pre-filled: an MCA renewal on the deal's own paper, the payoff shown as the prior balance
  if (t && mca && fd.get('make_docs')) {
    const { kindFor } = await import('@/lib/contracts.mjs');
    const today = todayNY(), fund = nextBiz(today);
    const a2 = { ...a, draws: [...a.draws, { id: 'renewal', date: fund, amount: t.amount, rate: 0, term: t.payments, feePct: t.amount ? t.fee / t.amount : 0, factor: t.factor, payAmt: t.pay }] };
    const signers = (a.owners || []).filter((o) => o.name).slice(0, 2).map((o) => ({ name: o.name, title: 'Owner', email: (o.email || '').toLowerCase() }));
    if (!signers.length && a.contact) signers.push({ name: a.contact, title: 'Owner', email: (a.email || '').toLowerCase() });
    const m = await makeContract(sb, profile, id, { kind: kindFor(a), date: today, drawId: 'renewal', signers, terms: { payoff: t.payoff } }, { account: a2, save: true });
    if (m.err) notes.push('Contract not made: ' + m.err);
    else {
      row.contract_id = m.cid;
      if (fd.get('send_docs')) {
        await sb.from('contracts').update({ status: 'sent', sent_at: new Date().toISOString() }).in('id', m.cids || [m.cid]).eq('status', 'draft');
        notes.push(`${m.title} is in their portal to sign.${m.note}`);
      } else notes.push(`${m.title} saved as a draft under Contracts: check it, then Send.${m.note}`);
    }
  }
  const { data: off, error } = await sb.from('renewal_offers').insert(row).select('id').single();
  if (error) back(id, { err: error.message });
  // emails: the client (portal logins and the deal's email) and ticked brokers
  if (fd.get('email_client') || brokerEmails.length) {
    const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
    const { data: br } = await sb.from('brands').select('name').eq('code', a.brand).maybeSingle();
    const from = br?.name || 'Trueline Capital', money2 = (x) => '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const per = a.payFreq === 'daily' ? 'business day' : 'week';
    const terms = t ? [`New funding: ${money2(t.amount)}`, ...(t.payoff ? [`Pays off your current balance: ${money2(t.payoff)}`] : []), ...(t.fee ? [`Fee: ${money2(t.fee)}`] : []),
      `You receive: ${money2(t.net)}`, `Payments: ${t.payments} of ${money2(t.pay)} each ${per}`] : [];
    const end = expires ? [`This offer is open until ${expires}.`] : [];
    if (fd.get('email_client')) {
      const { data: logins } = await sb.from('profiles').select('email').eq('role', 'customer').eq('account_id', id);
      const to = [...(logins || []).map((x) => x.email), a.email];
      const lines = kind === 'available'
        ? [`Hi ${a.contact || a.name},`, `Good news: ${a.name} is eligible for additional funding from ${from}.`, ...(note ? [note] : []), 'Sign in to your portal and tap "I\'m interested", or reply to this email, and we\'ll get it moving.', ...end]
        : [`Hi ${a.contact || a.name},`, `${from} is offering ${a.name} new funding:`, ...terms, ...(note ? [note] : []), row.contract_id && fd.get('send_docs') ? 'Your renewal contract is ready to sign in your portal.' : 'Sign in to your portal to let us know if you\'re interested.', ...end];
      const e = await emailPeople(to, kind === 'available' ? `You're eligible for more funding · ${a.name}` : `Your renewal offer · ${a.name}`, lines, `${site}/portal`, 'Open your portal');
      notes.push(e.sent ? 'Client emailed.' : `Client not emailed: ${e.why}.`);
    }
    if (brokerEmails.length) {
      const lines = [`Your client ${a.name} (${a.dealId}) has been ${kind === 'available' ? 'told they\'re eligible for more funding' : 'sent a renewal offer'} by ${from}.`, ...terms, ...end];
      const e = await emailPeople(brokerEmails, `Renewal for your client · ${a.name}`, lines, null);
      notes.push(e.sent ? `Broker${brokerEmails.length > 1 ? 's' : ''} emailed.` : `Broker not emailed: ${e.why}.`);
    }
  }
  back(id, { ok: `${kind === 'available' ? 'Eligibility note' : 'Renewal offer'} sent to the client's portal. ${notes.join(' ')}` });
}

export async function withdrawRenewal(fd) {
  const { sb } = await staffOnly();
  const id = String(fd.get('account_id') || '');
  const { error } = await sb.from('renewal_offers').update({ status: 'withdrawn' }).eq('id', fd.get('offer_id')).eq('account_id', id);
  back(id, error ? { err: error.message } : { ok: 'Offer withdrawn: the client no longer sees it.' });
}

// Owner deletes a deal that never moved money (a duplicate or a mistake); its files are removed too.
export async function deleteDeal(fd) {
  const { sb, profile } = await staffOnly();
  const id = String(fd.get('account_id') || ''), ret = String(fd.get('back') || '/admin');
  const to = (m) => redirect(`${ret}${ret.includes('?') ? '&' : '?'}${new URLSearchParams(m)}`);
  if (profile?.role !== 'owner') to({ err: 'Only an owner login can delete a deal.' });
  const [{ data: docs }, { data: cs }] = await Promise.all([sb.from('account_docs').select('file_path').eq('account_id', id), sb.from('contracts').select('file_path,signed_path,attachments').eq('account_id', id)]);
  const paths = [...(docs || []).map((d) => d.file_path), ...(cs || []).flatMap((c) => [c.file_path, c.signed_path, ...(c.attachments || []).map((x) => x.path)])].filter(Boolean);
  const { data: dealId, error } = await sb.rpc('delete_deal', { acc: id, reason: 'Deleted from the portfolio' });
  if (error) to({ err: error.message });
  const admin = supabaseAdmin();
  if (admin && paths.length) await admin.storage.from('deal-docs').remove(paths);
  revalidatePath('/admin');
  to({ ok: `${dealId} deleted.` });
}

// Sends a booked, unfunded draw to accounting to fund, with how fast it goes out (next funding run, fund now by ACH,
// or rush wire), and emails accounting. Sending again changes the speed (e.g. escalate to a wire) and emails again.
export async function requestFunding(fd) {
  const { sb, profile } = await staffOnly();
  const id = String(fd.get('account_id') || ''), did = String(fd.get('draw_id') || '');
  if (!['owner', 'underwriting', 'accounting', 'servicing'].includes(profile.role)) back(id, { err: 'Your login can’t send deals to funding.' });
  const { SPEEDS, nextRun } = await import('@/lib/funding.mjs');
  const speed = String(fd.get('speed') || 'run'); if (!SPEEDS[speed]) back(id, { err: 'Pick how fast to fund it.' });
  const note = String(fd.get('note') || '').trim().slice(0, 300) || null;
  const r = await loadOne(sb, id); const d = r?.a.draws.find((x) => x.id === did);
  if (!d) back(id, { err: 'Draw not found.' });
  if (d.disbursed) back(id, { err: 'That draw is already funded.' });
  if (d.batchId && speed !== 'wire') back(id, { err: 'That draw is already in an ACH file. Void the file first to change it, or send it as a rush wire.' });
  const { error } = await sb.from('draws').update({ fund_speed: speed, fund_requested_at: new Date().toISOString(), fund_requested_by: profile.email, fund_note: note }).eq('id', did).eq('account_id', id);
  if (error) back(id, { err: error.message });
  const { a, c } = r, p = c.perDraw[did] || {}, n = a.draws.indexOf(d) + 1;
  const [{ data: bank }, { data: br }, { data: s }] = await Promise.all([
    sb.from('bank_accounts').select('bank_name,last4,routing').eq('account_id', id).eq('active', true).eq('is_primary', true).maybeSingle(),
    sb.from('brands').select('name').eq('code', a.brand).maybeSingle(), sb.from('ach_settings').select('funding_runs').eq('id', 1).maybeSingle()]);
  const m = (v) => '$' + Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const what = a.product === 'mca' ? 'Advance' : `Draw ${n}`;
  const when = speed === 'run' ? `Fund in the next funding run: ${nextRun(s?.funding_runs)}.` : SPEEDS[speed].long;
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
  const head = speed === 'wire' ? 'RUSH WIRE' : speed === 'now' ? 'FUND NOW' : 'Next run';
  const res = await (await import('@/lib/notify')).notifyFunding({
    subject: `Funding request (${head}): ${a.dealId} ${a.name} · ${m(p.net)}`, cc: profile.email, link: `${site}/admin/accounting?tab=funding`,
    lines: [`${when}`, '', `Deal: ${a.dealId} · ${a.name} (${br?.name || a.brand})`, `${what}: ${m(d.amount)} dated ${d.date}`,
      `Withheld at funding (fees): ${m((p.fee || 0) + (p.orig || 0))}`, `Net to send the merchant: ${m(p.net)}`,
      `To: ${bank ? `${bank.bank_name || 'bank'} account ending ${bank.last4 || '????'}` : 'NO BANK ACCOUNT ON FILE: add it on the deal before funding'}`,
      ...(note ? [`Note: ${note}`] : []), `Sent to funding by ${profile.email}.`, '',
      speed === 'wire' ? 'After wiring, mark it funded with the wire reference in the funding queue.' : 'It is in the funding queue and in Accounting → ACH batches, ready for the NACHA file.'] });
  revalidatePath(`/admin/accounts/${id}`);
  back(id, { ok: `Sent to funding (${SPEEDS[speed].label}).${res.sent ? ` Accounting was emailed.` : ` No email went out (${res.why}).`}` });
}

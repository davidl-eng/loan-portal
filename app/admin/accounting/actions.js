'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { staffOnly } from '../guard';
import { loadAll } from '@/lib/data';
import { todayNY } from '@/lib/fmt';
import { abaOk, buildNacha, matchBankRows, nextBizDay, settingsReady, RCODES, instrBankId, allDebitsRow } from '@/lib/ach.mjs';

// Accounting writes: owner and accounting only. The database enforces the same rule.
async function acctOnly() {
  const w = await staffOnly();
  if (!['owner', 'accounting'].includes(w.profile.role)) throw new Error('Only owner or accounting can do this');
  return w;
}
const go = (tab, msg) => redirect(`/admin/accounting?${new URLSearchParams({ tab, ...msg })}`);
const errMsg = (e) => (String(e?.digest || e?.message || '').startsWith('NEXT_REDIRECT') ? 'You were signed out. Sign in again and retry.' : e.message);
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const nowNY = () => new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit' }).replace(/\D/g, '').slice(-4);

export async function saveAchSettings(fd) {
  const { sb } = await acctOnly();
  const g = (k) => String(fd.get(k) || '').trim();
  const row = { odfi_name: g('odfi_name'), odfi_routing: g('odfi_routing').replace(/\D/g, '') || null, imm_origin: g('imm_origin').replace(/\s/g, ''),
    origin_name: g('origin_name'), company_id: g('company_id').replace(/\s/g, ''), sec: g('sec') || 'CCD',
    debit_desc: g('debit_desc') || 'LOC PMT', credit_desc: g('credit_desc') || 'LOC DRAW', cutoff: g('cutoff') || '14:30', updated_at: new Date().toISOString(),
    file_ref: g('file_ref').slice(0, 8), addenda: fd.get('addenda') !== 'no', auto_clear: fd.get('auto_clear') !== 'no' };
  const rd = Number(g('return_days')); if (rd >= 1 && rd <= 10) row.return_days = Math.floor(rd);
  const nt = Number(g('next_trace')); if (nt >= 1 && nt <= 9999999) row.next_trace = Math.floor(nt);
  if (row.odfi_routing && !abaOk(row.odfi_routing)) go('settings', { err: 'That bank routing number fails the check-digit test. Check it against the ACH agreement.' });
  const { error } = await sb.from('ach_settings').update(row).eq('id', 1);
  if (error) go('settings', { err: error.message });
  go('settings', { ok: 'ACH settings saved' });
}

// What customers see when they say they'll wire or send ACH, and extra addresses to email about customer requests.
export async function savePortalSettings(fd) {
  const { sb } = await acctOnly();
  const emails = String(fd.get('notify_emails') || '').split(/[,;\s]+/).filter(Boolean);
  if (emails.some((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) go('settings', { err: 'One of the extra email addresses is not valid.' });
  const [r1, r2] = await Promise.all([sb.from('portal_settings').update({ pay_instructions: String(fd.get('pay_instructions') || '').trim().slice(0, 2000) || null, updated_at: new Date().toISOString() }).eq('id', 1),
    sb.from('ach_settings').update({ notify_emails: emails.join(', ') || null }).eq('id', 1)]);
  const e = r1.error || r2.error; go('settings', e ? { err: e.message } : { ok: 'Payment instructions saved' });
}

// Marks sent debits cleared once the return window has passed with no return (the same job runs on a schedule).
export async function clearNow() {
  const { sb } = await acctOnly();
  const { data, error } = await sb.rpc('run_auto_clear');
  if (error) go('bank', { err: error.message });
  revalidatePath('/admin'); go('bank', { ok: data ? `Marked ${data} debit${data === 1 ? '' : 's'} cleared (no return within the return window).` : 'Nothing to clear: no sent debits are past the return window.' });
}

// Bank account on a deal (routing, account number, voided check). Account number is write-only here.
export async function saveBank(fd) {
  const { sb } = await acctOnly();
  const id = fd.get('account_id'); const back = (m) => redirect(`/admin/accounts/${id}?${new URLSearchParams(m)}#bank`);
  const routing = String(fd.get('routing') || '').replace(/\D/g, ''); const num = String(fd.get('account_number') || '').replace(/\s/g, '');
  if (routing && !abaOk(routing)) back({ err: 'Routing number fails the check-digit test' });
  if (num && !/^[0-9A-Za-z-]{2,17}$/.test(num)) back({ err: 'Account number must be 2–17 letters or digits' });
  const row = { holder: fd.get('holder') || null, bank_name: fd.get('bank_name') || null, routing: routing || null,
    acct_type: fd.get('acct_type') === 'savings' ? 'savings' : 'checking', verified: fd.get('verified') || null, nickname: String(fd.get('nickname') || '').trim().slice(0, 40) || null };
  if (num) row.account_number = num;
  const which = fd.get('bank_id') || '';   // '' = the primary account, 'new' = another account, else that account
  if (which === 'new' && !num) back({ err: 'Enter the account number for the new account' });
  const file = fd.get('check');
  if (file && typeof file === 'object' && file.size > 0) {
    if (file.size > 4 * 1024 * 1024) back({ err: 'Voided check must be under 4 MB. Upload a screenshot of the photo, or attach it under Business & documents (up to 25 MB).' });
    if (!/^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(file.type)) back({ err: 'Voided check must be a photo (JPG, PNG) or a PDF. iPhone HEIC photos: take a screenshot of the photo and upload that.' });
    const path = `${id}/${Date.now()}-${String(file.name || 'check').replace(/[^A-Za-z0-9._-]/g, '_').slice(-60)}`;
    const up = await sb.storage.from('voided-checks').upload(path, file, { contentType: file.type });
    if (up.error) back({ err: 'Upload failed: ' + up.error.message });
    row.voided_check_path = path;
  }
  let r;
  if (which === 'new') {
    const { data: any } = await sb.from('bank_accounts').select('id').eq('account_id', id).eq('active', true).eq('is_primary', true).maybeSingle();
    r = await sb.from('bank_accounts').insert({ ...row, account_id: id, is_primary: !any });
  } else {
    const { data: cur } = which ? await sb.from('bank_accounts').select('id').eq('id', which).eq('account_id', id).eq('active', true).maybeSingle()
      : await sb.from('bank_accounts').select('id').eq('account_id', id).eq('active', true).eq('is_primary', true).maybeSingle();
    r = cur ? await sb.from('bank_accounts').update(row).eq('id', cur.id) : await sb.from('bank_accounts').insert({ ...row, account_id: id });
  }
  if (r.error) back({ err: r.error.message });
  revalidatePath(`/admin/accounts/${id}`);
  back({ ok: which === 'new' ? 'Another bank account added. Debit instructions can now switch debits to it.' : 'Bank account saved' });
}

// Make another of the deal's accounts the primary (the one every debit comes from unless an instruction names another).
export async function setPrimaryBank(fd) {
  const { sb } = await acctOnly();
  const id = fd.get('account_id'), bid = fd.get('bank_id'); const back = (m) => redirect(`/admin/accounts/${id}?${new URLSearchParams(m)}#bank`);
  const { data: b } = await sb.from('bank_accounts').select('id').eq('id', bid).eq('account_id', id).eq('active', true).maybeSingle();
  if (!b) back({ err: 'That account is not on this deal' });
  const r1 = await sb.from('bank_accounts').update({ is_primary: false }).eq('account_id', id).eq('active', true).eq('is_primary', true);
  const r2 = r1.error ? r1 : await sb.from('bank_accounts').update({ is_primary: true }).eq('id', bid);
  if (r2.error) back({ err: r2.error.message });
  revalidatePath(`/admin/accounts/${id}`); back({ ok: 'Primary account changed. Debits come from it unless an instruction names another.' });
}

// Take an account off the deal (kept on record; past debits still show it). The primary can't be removed while others remain.
export async function retireBank(fd) {
  const { sb } = await acctOnly();
  const id = fd.get('account_id'), bid = fd.get('bank_id'); const back = (m) => redirect(`/admin/accounts/${id}?${new URLSearchParams(m)}#bank`);
  const { data: b } = await sb.from('bank_accounts').select('id,is_primary').eq('id', bid).eq('account_id', id).eq('active', true).maybeSingle();
  if (!b) back({ err: 'That account is not on this deal' });
  if (b.is_primary) back({ err: 'Make another account primary first' });
  const { data: inUse } = await sb.from('debit_instructions').select('id').eq('bank_account_id', bid).limit(1);
  const r = await sb.from('bank_accounts').update({ active: false }).eq('id', bid);
  if (r.error) back({ err: r.error.message });
  revalidatePath(`/admin/accounts/${id}`); back({ ok: `Account removed from the deal.${inUse?.length ? ' Instructions that named it now show "account no longer on file": cancel them or add a new instruction.' : ''}` });
}

// Shows the full account number once; the database logs who looked.
export async function revealBankNumber(accountId, bankId) {
  const { sb } = await acctOnly();
  const { data, error } = await sb.rpc('bank_numbers', { ids: [accountId], purpose: 'Viewed on account page' });
  if (error) return { error: error.message };
  const b = (data || []).find((x) => (bankId ? x.id === bankId : x.is_primary)) || data?.[0];
  return { number: b?.account_number || '' };
}

// From the daily cash report: create pending ACH debits dated the effective date.
export async function initiateDebits(fd) {
  const { sb } = await acctOnly();
  const eff = fd.get('effective'); if (!isDate(eff)) go('daily', { err: 'Bad effective date' });
  const ids = fd.getAll('ids'); if (!ids.length) go('daily', { err: 'Tick at least one deal' });
  const amounts = Object.fromEntries(ids.map((id) => [id, Number(fd.get('amt_' + id))]));
  const { data: existing } = await sb.from('payments').select('account_id').in('account_id', ids).eq('pay_date', eff).eq('status', 'pending').eq('method', 'ACH');
  const skip = new Set((existing || []).map((p) => p.account_id));
  const rows = ids.filter((id) => !skip.has(id) && amounts[id] > 0).map((id) => ({ account_id: id, pay_date: eff, amount: Math.round(amounts[id] * 100) / 100,
    status: 'pending', method: 'ACH', kind: 'regular', note: 'Initiated from daily cash report', bank_account_id: fd.get('bank_' + id) || null }));
  if (rows.length) { const { error } = await sb.from('payments').insert(rows); if (error) go('daily', { err: error.message }); }
  go('ach', { ok: `${rows.length} debit${rows.length === 1 ? '' : 's'} created for ${eff}${skip.size ? `; ${skip.size} skipped (already initiated)` : ''}. Now build the ACH file.` });
}

async function batchItems(sb, { payIds, drawIds, purpose }) {
  const all = await loadAll(sb);
  const items = [];
  for (const { a, c } of all) {
    // a debit with no account saved on it (entered by hand, or from an approved request) follows any account-switch instruction for its date
    for (const p of a.payments) if (payIds.includes(p.id)) items.push({ credit: false, accountId: a.id, bankId: p.bankId || instrBankId(a, p.date), paymentId: p.id, amount: p.amount, name: a.name, indId: a.dealId, trace: p.trace });
    for (const d of a.draws) if (drawIds.includes(d.id)) items.push({ credit: true, accountId: a.id, drawId: d.id, amount: c.perDraw[d.id].net, name: a.name, indId: a.dealId });
  }
  const ids = [...new Set(items.map((i) => i.accountId))];
  const { data: nums, error } = ids.length ? await sb.rpc('bank_numbers', { ids, purpose }) : { data: [] };
  if (error) throw new Error(error.message);
  // a debit drawn from a named account (by instruction) uses that one; everything else the deal's primary account
  const prim = Object.fromEntries((nums || []).filter((b) => b.is_primary).map((b) => [b.account_id, b])), byId = Object.fromEntries((nums || []).map((b) => [b.id, b]));
  const pick = (i) => (i.bankId ? byId[i.bankId] : prim[i.accountId]);
  // each deal goes out under its brand's ACH batch (Accounting -> ACH settings -> Brands)
  const [{ data: brands }, { data: origs }] = await Promise.all([sb.from('brands').select('code,originator'), sb.from('ach_originators').select('*')]);
  const brandOf = Object.fromEntries(all.map(({ a }) => [a.id, a.brand || 'trueline']));
  const origFor = (accountId) => { const code = (brands || []).find((b) => b.code === brandOf[accountId])?.originator; return (origs || []).find((o) => o.code === code && o.active !== false && o.company_id) || null; };
  items.forEach((i) => { i.orig = origFor(i.accountId); });
  const noBatch = [...new Set(items.filter((i) => !i.orig).map((i) => `${i.indId} (${brandOf[i.accountId]})`))];
  if (noBatch.length) throw new Error(`No ACH batch is set for the brand of: ${noBatch.join(', ')}. Set it under Accounting → ACH settings → Brands.`);
  const missing = items.filter((i) => { const b = pick(i); return !b || !abaOk(b.routing) || !b.account_number; });
  items.forEach((i) => { const b = pick(i) || {}; i.routing = b.routing; i.account = b.account_number; i.type = b.acct_type; });
  return { items, missing };
}

export async function createAchBatch(_prev, fd) {
  try {
    const { sb } = await acctOnly();
    const eff = fd.get('effective'); if (!isDate(eff)) return { error: 'Pick an effective date' };
    const payIds = fd.getAll('pay'), drawIds = fd.getAll('draw');
    if (!payIds.length && !drawIds.length) return { error: 'Tick at least one debit or draw' };
    const { data: s } = await sb.from('ach_settings').select('*').eq('id', 1).single();
    if (!settingsReady(s)) return { error: 'Fill in the ACH settings tab first (bank name, routing, company name and company ID).' };
    const { items, missing } = await batchItems(sb, { payIds, drawIds, purpose: 'ACH file' });
    if (missing.length) return { error: `No valid bank account on file for: ${[...new Set(missing.map((m) => m.indId))].join(', ')}` };
    const f = buildNacha(items, eff, s, todayNY(), nowNY());
    if (f.bad) return { error: 'File failed its format check; nothing was saved.' };
    const deb = items.filter((i) => !i.credit), cr = items.filter((i) => i.credit);
    await sb.from('ach_settings').update({ next_trace: f.nextSeq }).eq('id', 1);
    const { data: b, error } = await sb.from('ach_batches').insert({ effective: eff, debit_count: deb.length, debit_total: f.totD, credit_count: cr.length, credit_total: f.totC }).select('id').single();
    if (error) return { error: error.message };
    for (const i of deb) await sb.from('payments').update({ batch_id: b.id, trace: i.trace, pay_date: eff }).eq('id', i.paymentId);
    for (const i of cr) await sb.from('draws').update({ batch_id: b.id, disbursed_ref: 'ACH ' + i.trace }).eq('id', i.drawId);
    revalidatePath('/admin/accounting');
    return { ok: `Batch created: ${deb.length} debit${deb.length === 1 ? '' : 's'} ($${f.totD.toFixed(2)}), ${cr.length} credit${cr.length === 1 ? '' : 's'} ($${f.totC.toFixed(2)}).`,
      file: f.text, name: `ACH-${eff}-${b.id.slice(0, 6)}.txt` };
  } catch (e) { return { error: errMsg(e) }; }
}

// Re-create a batch's file (same items, same order, same traces).
export async function downloadBatch(batchId) {
  try {
    const { sb } = await acctOnly();
    const [{ data: s }, { data: b }, { data: ps }, { data: ds }] = await Promise.all([
      sb.from('ach_settings').select('*').eq('id', 1).single(), sb.from('ach_batches').select('*').eq('id', batchId).single(),
      sb.from('payments').select('id,trace').eq('batch_id', batchId), sb.from('draws').select('id,disbursed_ref').eq('batch_id', batchId)]);
    const { items, missing } = await batchItems(sb, { payIds: ps.map((p) => p.id), drawIds: ds.map((d) => d.id), purpose: 'ACH file re-download' });
    if (missing.length) return { error: 'A bank account in this batch is missing or invalid now' };
    const tr = Object.fromEntries([...ps.map((p) => [p.id, p.trace]), ...ds.map((d) => [d.id, String(d.disbursed_ref || '').replace('ACH ', '')])]);
    items.sort((x, y) => (x.credit - y.credit) || String(tr[x.paymentId || x.drawId]).localeCompare(String(tr[y.paymentId || y.drawId])));
    const first = Math.min(...Object.values(tr).map((t) => Number(String(t).slice(-7))).filter(Number.isFinite));
    const f = buildNacha(items, b.effective, { ...s, next_trace: first }, b.created_at.slice(0, 10), nowNY());
    return { file: f.text, name: `ACH-${b.effective}-${b.id.slice(0, 6)}.txt` };
  } catch (e) { return { error: errMsg(e) }; }
}

export async function markBatchSent(fd) {
  const { sb } = await acctOnly(); const id = fd.get('batch_id');
  const { error } = await sb.from('ach_batches').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', id).eq('status', 'created');
  if (error) go('ach', { err: error.message });
  await sb.from('draws').update({ disbursed: true }).eq('batch_id', id);
  go('ach', { ok: 'Batch marked sent. Its draws are now funded; its debits stay pending until the bank file says cleared or returned.' });
}

export async function voidBatch(fd) {
  const { sb } = await acctOnly(); const id = fd.get('batch_id');
  const { data: b } = await sb.from('ach_batches').select('status').eq('id', id).single();
  if (b?.status !== 'created') go('ach', { err: 'Only a batch that has not been sent can be voided' });
  await sb.from('payments').update({ batch_id: null, trace: null }).eq('batch_id', id).eq('status', 'pending');
  await sb.from('draws').update({ batch_id: null, disbursed_ref: null }).eq('batch_id', id).eq('disbursed', false);
  await sb.from('ach_batches').update({ status: 'void' }).eq('id', id);
  go('ach', { ok: 'Batch voided. Its debits and draws are back in the queue.' });
}

// Bank activity: the server re-checks every row against current data before posting.
export async function postBankRows(_prev, fd) {
  try {
    const { sb } = await acctOnly();
    const aoa = JSON.parse(fd.get('aoa') || '[]'); const assign = JSON.parse(fd.get('assign') || '{}'); const fileName = String(fd.get('file') || 'Pasted rows').slice(0, 120);
    if (!Array.isArray(aoa) || aoa.length > 5000) return { error: 'File too large (5,000 rows max per post)' };
    const all = await loadAll(sb); const rows = matchBankRows(aoa, all.map((x) => x.a), assign);
    const go2 = rows.filter((x) => ['clear', 'new', 'ret'].includes(x.kind));
    if (!go2.length) return { error: 'Nothing to post' };
    const { data: imp, error: e1 } = await sb.from('bank_imports').insert({ file_name: fileName, rows_total: rows.length, rows_posted: go2.length }).select('id').single();
    if (e1) return { error: e1.message };
    for (const x of go2) {
      let paymentId = x.paymentId, applied = '';
      if (x.kind === 'clear') {
        await sb.from('payments').update({ status: 'cleared', clear_date: x.date, bank_ref: x.ref || null }).eq('id', x.paymentId); applied = 'Cleared debit dated ' + x.payDate;
      } else if (x.kind === 'new') {
        const { data: p, error } = await sb.from('payments').insert({ account_id: x.accountId, pay_date: x.date, amount: x.amount, status: 'cleared', clear_date: x.date,
          method: 'ACH', kind: 'regular', bank_ref: x.ref || null, note: x.note || 'From bank activity file' }).select('id').single();
        if (error) return { error: error.message }; paymentId = p.id; applied = 'New cleared payment';
      } else {
        await sb.from('payments').update({ status: 'returned', ret_code: x.code, ret_date: x.date, bank_ref: x.ref || null, note: `${x.code} ${RCODES[x.code] || x.note || ''}`.trim() }).eq('id', x.paymentId);
        applied = 'Returned debit dated ' + x.payDate;
      }
      await sb.from('bank_activity').insert({ import_id: imp.id, account_id: x.accountId, deal_id: x.dealId, act_date: x.date, amount: x.amount, code: x.code,
        trace: x.ref || null, note: x.note || null, result: x.kind === 'clear' ? 'cleared' : x.kind === 'new' ? 'new' : 'returned', payment_id: paymentId, applied });
    }
    revalidatePath('/admin'); revalidatePath('/admin/accounting');
    return { ok: `${go2.length} row${go2.length === 1 ? '' : 's'} posted to deal ledgers; ${rows.length - go2.length} not posted.` };
  } catch (e) { return { error: errMsg(e) }; }
}

// Spreadsheet-built files: remember the totals (never account numbers) and move the trace counter on.
export async function recordSheetFile(info) {
  try {
    const { sb } = await acctOnly();
    const row = { source: String(info.source || '').slice(0, 200), effective: info.effective, entries: Number(info.entries) || 0, debit_total: Number(info.debit) || 0,
      credit_total: Number(info.credit) || 0, first_trace: Number(info.firstTrace) || null, last_trace: Number(info.lastTrace) || null,
      batches: (info.batches || []).map((b) => ({ desc: String(b.desc).slice(0, 10), companyName: String(b.companyName).slice(0, 16), count: Number(b.count), total: Number(b.total) })) };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.effective)) return { error: 'Bad effective date' };
    const { error } = await sb.from('ach_files').insert(row); if (error) return { error: error.message };
    if (row.last_trace) await sb.from('ach_settings').update({ next_trace: row.last_trace + 1 }).eq('id', 1);
    revalidatePath('/admin/accounting');
    return { ok: true };
  } catch (e) { return { error: errMsg(e) }; }
}

export async function saveOriginator(fd) {
  const { sb } = await acctOnly();
  const code = String(fd.get('code') || '').trim(); const del = fd.get('delete') === '1';
  if (!/^[A-Za-z0-9 ]{1,10}$/.test(code)) go('settings', { err: 'Batch description must be 1–10 letters or digits' });
  if (del) { const { error } = await sb.from('ach_originators').delete().eq('code', code); if (error) go('settings', { err: error.message }); go('settings', { ok: `Removed ${code}` }); }
  const row = { code, company_name: String(fd.get('company_name') || '').trim().slice(0, 16), company_id: String(fd.get('company_id') || '').replace(/\s/g, '').slice(0, 10),
    sec: ['CCD', 'PPD', 'WEB'].includes(fd.get('sec')) ? fd.get('sec') : 'CCD', updated_at: new Date().toISOString() };
  if (!row.company_name || !row.company_id) go('settings', { err: 'Company name and company ID are required' });
  const { error } = await sb.from('ach_originators').upsert(row); if (error) go('settings', { err: error.message });
  go('settings', { ok: `Saved ${code}` });
}

// Links a brand to the funder batch its debits go out under. Only owners may change brands (the database enforces this too).
export async function saveBrandBatch(fd) {
  const { sb } = await acctOnly();
  const code = String(fd.get('brand') || ''); const originator = String(fd.get('originator') || '') || null;
  const { data, error } = await sb.from('brands').update({ originator }).eq('code', code).select('code');
  if (error) go('settings', { err: error.message });
  if (!data?.length) go('settings', { err: 'Only an owner can change which batch a brand uses.' });
  go('settings', { ok: `Saved ${code}` });
}

// Bulk bank-account import: rows of { dealId, holder, bank, routing, account, type }. Re-validated here; a deal's active
// account is updated, or one is added. Rows with errors are skipped and reported back.
export async function importBankAccounts(rows) {
  const { sb } = await acctOnly();
  if (!Array.isArray(rows) || !rows.length || rows.length > 2000) return { error: 'Nothing to import' };
  const { data: accts } = await sb.from('accounts').select('id, deal_id');
  const byDeal = Object.fromEntries((accts || []).map((a) => [a.deal_id.toUpperCase(), a.id]));
  let saved = 0; const bad = [];
  for (const [i, r] of rows.entries()) {
    const id = byDeal[String(r.dealId || '').trim().toUpperCase()]; const routing = String(r.routing || '').replace(/\D/g, ''); const num = String(r.account || '').replace(/\s/g, '');
    const why = !id ? 'unknown Deal ID' : !abaOk(routing) ? 'routing number fails the check-digit test' : !/^[0-9A-Za-z-]{2,17}$/.test(num) ? 'account number must be 2–17 letters or digits' : '';
    if (why) { bad.push(`row ${i + 2}: ${why}`); continue; }
    const row = { holder: r.holder || null, bank_name: r.bank || null, routing, account_number: num, acct_type: /sav/i.test(r.type || '') ? 'savings' : 'checking' };
    const { data: cur } = await sb.from('bank_accounts').select('id').eq('account_id', id).eq('active', true).eq('is_primary', true).maybeSingle();
    const res = cur ? await sb.from('bank_accounts').update(row).eq('id', cur.id) : await sb.from('bank_accounts').insert({ ...row, account_id: id });
    if (res.error) bad.push(`row ${i + 2}: ${res.error.message}`); else saved++;
  }
  revalidatePath('/admin/accounting');
  return { ok: `Saved ${saved} bank account${saved === 1 ? '' : 's'}.`, bad };
}

// Scheduled emails: on/off, times (New York), and a "send it now" test.
export async function saveJobSettings(fd) {
  const { sb } = await acctOnly();
  const t = (k, d) => { const v = String(fd.get(k) || '').trim(); return /^\d{1,2}:\d{2}$/.test(v) ? v.padStart(5, '0') : d; };
  const row = { jobs_on: fd.get('jobs_on') !== 'no', sameday_run: t('sameday_run', '10:30'), sameday_cutoff: t('sameday_cutoff', '11:30'), daily_run: t('daily_run', '14:00') };
  if (row.sameday_run >= row.sameday_cutoff) go('settings', { err: 'The same-day reminder has to go out before the same-day cut-off.' });
  const { error } = await sb.from('ach_settings').update(row).eq('id', 1);
  go('settings', error ? { err: error.message } : { ok: 'Scheduled emails saved' });
}
export async function sendJobNow(fd) {
  const { sb } = await acctOnly();
  const { JOBS } = await import('@/lib/jobs'); const job = String(fd.get('job'));
  if (!JOBS[job]) go('settings', { err: 'Unknown email' });
  const { data: s } = await sb.from('ach_settings').select('*').eq('id', 1).maybeSingle();
  let r; try { r = await JOBS[job](sb, todayNY(), s); } catch (e) { go('settings', { err: errMsg(e) }); }
  go('settings', { ok: `${job === 'sameday' ? 'Same-day reminder' : 'Daily cash report'}: ${r}` });
}

// Month close. Closing moves the date forward (owner or accounting); moving it back reopens, which the database lets
// only an owner do. Months are closed whole, and never the current month.
export async function setBooksClose(fd) {
  const { sb } = await acctOnly();
  const raw = String(fd.get('through') || ''), through = raw === 'none' ? null : raw;
  if (through !== null) {
    if (!isDate(through)) go('settings', { err: 'Pick a month to close' });
    const d = new Date(through + 'T12:00:00Z'), next = new Date(d); next.setUTCDate(d.getUTCDate() + 1);
    if (next.getUTCDate() !== 1) go('settings', { err: 'Books close at the end of a month' });
    if (through >= todayNY()) go('settings', { err: 'Only a month that has ended can be closed' });
  }
  const note = String(fd.get('note') || '').trim() || null;
  const { error } = await sb.from('book_closes').insert({ closed_through: through, note });
  if (error) go('settings', { err: error.message });
  go('settings', { ok: through ? `Books closed through ${through}.` : 'All months reopened.' });
}

// ---------- automatic bounce report ----------
import { sendEmail, esc as escHtml } from '@/lib/notify';
import { supabaseAdmin } from '@/lib/supabase/admin';
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const emailsIn = (s) => String(s || '').split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_RE.test(e));
const usD = (iso) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '');
const usd = (n) => '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
import { deliverBounces, cleanRows, reportKey } from '@/lib/bounces';
import { parseRoutes } from '@/lib/bouncemail.mjs';
import { nyNow } from '@/lib/jobs';

// Loading the Return Item report holds it for the 8:30 bounce emails (sent at the next check if it's already past 8:30).
// manual = "Send now": goes out straight away, with the notes typed on the page.
export async function sendBounceReport({ reportDate, rows, manual = false }) {
  try {
    const { sb } = await acctOnly();
    const clean = cleanRows(rows);
    if (!clean.length) return { sent: false, why: 'No returns in this report, so there is nothing to send.' };
    if (manual) return await deliverBounces(sb, { reportDate, rows: clean, manual: true });
    const key = reportKey(reportDate, clean);
    const { data: had } = await sb.from('bounce_reports').select('created_at,sent_to').eq('report_key', key).maybeSingle();
    if (had) return { sent: false, already: true, at: had.created_at, to: had.sent_to };
    const { data: q } = await sb.from('bounce_queue').select('sent_at').eq('report_key', key).maybeSingle();
    if (!q) { const { error } = await sb.from('bounce_queue').insert({ report_key: key, report_date: /^\d{4}-\d{2}-\d{2}$/.test(reportDate) ? reportDate : null, rows: clean }); if (error) return { sent: false, why: error.message }; }
    const { data: st } = await sb.from('ach_settings').select('bounce_run').eq('id', 1).maybeSingle();
    const at = /^\d{1,2}:\d{2}$/.test(st?.bounce_run || '') ? st.bounce_run.padStart(5, '0') : '08:30';
    return { sent: false, queued: true, at, late: nyNow().hm >= at };
  } catch (e) { return { sent: false, why: errMsg(e) }; }
}

export async function saveBounceSettings(fd) {
  const { sb } = await acctOnly();
  const raw = String(fd.get('bounce_emails') || '').split(/[,;\s]+/).filter(Boolean);
  if (raw.some((e) => !EMAIL_RE.test(e))) go('settings', { err: 'One of the bounce report addresses is not valid.' });
  const routes = String(fd.get('bounce_routes') || '').slice(0, 4000);
  const bad = routes.split(/\n/).filter((l) => l.trim() && !parseRoutes(l).length);
  if (bad.length) go('settings', { err: `Write each route as "Funder: email, email". This line isn't: ${bad[0].slice(0, 60)}` });
  const bt = String(fd.get('bounce_run') || '08:30');
  const r = await sb.from('ach_settings').update({ bounce_emails: raw.join(', ') || null, bounce_routes: routes.trim() || null, bounce_run: /^\d{2}:\d{2}$/.test(bt) ? bt : '08:30' }).eq('id', 1);
  go('settings', r.error ? { err: r.error.message } : { ok: 'Bounce report recipients saved' });
}

// Records broker commissions as paid (wire, check, or ACH sent outside the portal). item = brokerId|kind|drawId|amount.
export async function markCommissionsPaid(fd) {
  const { sb } = await acctOnly();
  const back = String(fd.get('back') || '/admin/accounting?tab=commissions'), to = (m) => redirect(`${back.startsWith('/admin/accounting') ? back : '/admin/accounting?tab=commissions'}&${new URLSearchParams(m)}`);
  const date = fd.get('pay_date'), ref = String(fd.get('ref') || '').trim().slice(0, 80) || null;
  if (!isDate(date)) to({ err: 'Enter the date paid' });
  const rows = fd.getAll('item').map((v) => String(v).split('|')).filter((x) => x.length === 4 && Number(x[3]) > 0)
    .map(([broker_id, kind, draw_id, amount]) => ({ broker_id, kind: kind === 'trailing' ? 'trailing' : 'upfront', draw_id: kind === 'trailing' ? null : draw_id || null, amount: Math.round(Number(amount) * 100) / 100, pay_date: date, ref, status: 'done', note: 'Paid from Accounting → Broker commissions' }));
  if (!rows.length) to({ err: 'Tick at least one commission' });
  const { error } = await sb.from('broker_payments').insert(rows);
  if (error) to({ err: error.message });
  revalidatePath('/admin/accounting'); revalidatePath('/admin/syndication');
  to({ ok: `${rows.length} commission payment${rows.length === 1 ? '' : 's'} recorded, ${rows.reduce((t, r) => t + r.amount, 0).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}` });
}

// The day's debits as the master workbook's "All Debits" sheet (full bank numbers, owner/accounting only, logged in the audit log).
export async function allDebitsSheet(prev, fd) {
  try {
    const { sb } = await acctOnly();
    const ids = fd.getAll('ids'); if (!ids.length) return { err: 'Tick at least one deal.' };
    const all = await loadAll(sb); const byId = Object.fromEntries(all.map((r) => [r.a.id, r.a]));
    const { data: brands } = await sb.from('brands').select('code,originator');
    const orig = Object.fromEntries((brands || []).map((b) => [b.code, b.originator || '']));
    const { data: nums, error } = await sb.rpc('bank_numbers', { ids, purpose: 'All Debits sheet' });
    if (error) return { err: error.message };
    const byBank = Object.fromEntries((nums || []).map((b) => [b.id, b])), prim = Object.fromEntries((nums || []).filter((b) => b.is_primary).map((b) => [b.account_id, b]));
    const rows = [], skipped = [];
    for (const id of ids) {
      const a = byId[id], amt = Number(fd.get('amt_' + id)), bid = fd.get('bank_' + id);
      const b = (bid && byBank[bid]) || prim[id];
      if (!a || !(amt > 0) || !b) { skipped.push(a?.dealId || id); continue; }
      rows.push(allDebitsRow(a, amt, b, orig[a.brand || 'trueline'] || 'TrlnPmt'));
    }
    return { rows, skipped, eff: fd.get('effective') };
  } catch (e) { return { err: errMsg(e) }; }
}

// A brand's letterhead lines (owner) and the payoff wire instructions printed on its letters (owner or accounting).
export async function saveLetterhead(fd) {
  const { sb, profile } = await acctOnly();
  const code = String(fd.get('brand') || ''), t = (k, m = 200) => String(fd.get(k) || '').trim().slice(0, m) || null;
  const msgs = [];
  if (profile.role === 'owner') {
    const { error } = await sb.from('brands').update({ letter_address: t('letter_address'), support_email: t('support_email', 120), support_phone: t('support_phone', 40) }).eq('code', code);
    if (error) go('letters', { err: error.message });
  }
  const routing = String(fd.get('routing') || '').replace(/\D/g, ''), acct = String(fd.get('account_number') || '').replace(/[^\d]/g, '');
  const { data: cur } = await sb.from('brand_payoff_wire').select('account_number').eq('brand', code).maybeSingle();
  const anyWire = t('bank_name') || t('account_name') || t('holder_address') || routing || acct;
  if (anyWire) {
    if (routing && !abaOk(routing)) go('letters', { err: `${routing} is not a valid routing number.` });
    if (acct && (acct.length < 4 || acct.length > 17)) go('letters', { err: 'The account number should be 4 to 17 digits.' });
    const row = { brand: code, bank_name: t('bank_name', 80), account_name: t('account_name', 120), holder_address: t('holder_address'), routing: routing || null,
      account_number: acct || cur?.account_number || null, updated_by: profile.email, updated_at: new Date().toISOString() };
    const { error } = await sb.from('brand_payoff_wire').upsert(row);
    if (error) go('letters', { err: error.message });
    msgs.push('wire instructions');
  }
  revalidatePath('/admin/accounting');
  go('letters', { ok: `Saved ${profile.role === 'owner' ? 'the letterhead' : ''}${profile.role === 'owner' && msgs.length ? ' and ' : ''}${msgs.join('')} for ${code}.` });
}

export async function saveFundingSettings(fd) {
  const { sb } = await acctOnly();
  const { parseRuns } = await import('@/lib/funding.mjs');
  const runs = parseRuns(fd.get('funding_runs'));
  const emails = String(fd.get('funding_emails') || '').split(/[,;\s]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)).slice(0, 20);
  const { error } = await sb.from('ach_settings').update({ funding_runs: runs.join(', ') || null, funding_emails: emails.join(', ') || null }).eq('id', 1);
  go('funding', error ? { err: error.message } : { ok: 'Funding schedule saved.' });
}

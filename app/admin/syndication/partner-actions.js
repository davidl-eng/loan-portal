'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { staffOnly } from '../guard';
import { abaOk, settingsReady } from '@/lib/ach.mjs';
import { buildFile } from '@/lib/nacha.mjs';
import { todayNY } from '@/lib/fmt';

// Partner banking, documents, our funding accounts, and the ACH credit file that pays syndicators and brokers.
async function roleIn(roles) { const w = await staffOnly(); if (!roles.includes(w.profile.role)) redirect('/admin/syndication'); return w; }
const kindOf = (fd) => (fd.get('kind_of') === 'broker' ? 'broker' : 'syndicator');
const pageOf = (fd) => `/admin/syndication/partner?kind=${kindOf(fd)}&id=${fd.get('partner_id')}`;
const back = (fd, m) => redirect(pageOf(fd) + '&' + new URLSearchParams(m));
const errMsg = (e) => (String(e?.message || e).includes('NEXT_REDIRECT') ? 'You were signed out. Sign in again and retry.' : String(e?.message || e));
const nowNY = () => new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit', minute: '2-digit' }).replace(/\D/g, '').slice(-4);
const DOC_TYPES = /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/;

async function upload(sb, fd, file, kind, who) {
  if (!file || typeof file !== 'object' || !file.size) return null;
  if (file.size > 4 * 1024 * 1024) back(fd, { err: 'Files must be under 4 MB here. For a bigger PDF, print it to PDF again or take a screenshot.' });
  if (!DOC_TYPES.test(file.type)) back(fd, { err: 'Upload a PDF or a photo (JPG, PNG). iPhone HEIC photos: upload a screenshot of the photo.' });
  const path = `${kindOf(fd)}/${fd.get('partner_id')}/${Date.now()}-${String(file.name || 'file').replace(/[^A-Za-z0-9._-]/g, '_').slice(-60)}`;
  const up = await sb.storage.from('partner-docs').upload(path, file, { contentType: file.type });
  if (up.error) back(fd, { err: 'Upload failed: ' + up.error.message });
  const { error } = await sb.from('partner_docs').insert({ [kindOf(fd) + '_id']: fd.get('partner_id'), kind, file_path: path, file_name: String(file.name || '').slice(0, 120), uploaded_by: who });
  if (error) back(fd, { err: error.message });
  return path;
}

export async function savePartnerBank(fd) {
  const w = await roleIn(['owner', 'accounting']); const { sb } = w;
  const routing = String(fd.get('routing') || '').replace(/\D/g, ''); const num = String(fd.get('account_number') || '').replace(/\s/g, '');
  if (!abaOk(routing)) back(fd, { err: 'Routing number fails the check-digit test' });
  if (num && !/^[0-9A-Za-z-]{2,17}$/.test(num)) back(fd, { err: 'Account number must be 2–17 letters or digits' });
  const col = kindOf(fd) + '_id';
  const row = { holder: fd.get('holder') || null, bank_name: fd.get('bank_name') || null, routing, acct_type: fd.get('acct_type') === 'savings' ? 'savings' : 'checking', verified: fd.get('verified') || null };
  if (num) row.account_number = num;
  const { data: cur } = await sb.from('partner_bank_accounts').select('id').eq(col, fd.get('partner_id')).eq('active', true).maybeSingle();
  if (!cur && !num) back(fd, { err: 'Enter the account number' });
  const r = cur ? await sb.from('partner_bank_accounts').update(row).eq('id', cur.id) : await sb.from('partner_bank_accounts').insert({ ...row, [col]: fd.get('partner_id') });
  if (r.error) back(fd, { err: r.error.message });
  await upload(sb, fd, fd.get('check'), 'voided_check', `${w.user.email} (${w.profile.role})`);
  revalidatePath('/admin/syndication/partner'); back(fd, { ok: 'Bank account saved' });
}

export async function revealPartnerNumber(bankId) {
  try { const { sb } = await roleIn(['owner', 'accounting']);
    const { data, error } = await sb.rpc('partner_bank_numbers', { ids: [bankId], purpose: 'Viewed on partner page' });
    if (error) return { error: error.message }; return { number: data?.[0]?.account_number || '' };
  } catch (e) { return { error: errMsg(e) }; }
}

export async function uploadPartnerDoc(fd) {
  const w = await roleIn(['owner', 'accounting', 'underwriting']);
  const kind = ['voided_check', 'agreement', 'w9', 'id', 'other'].includes(fd.get('doc_kind')) ? fd.get('doc_kind') : 'other';
  const p = await upload(w.sb, fd, fd.get('file'), kind, `${w.user.email} (${w.profile.role})`);
  if (!p) back(fd, { err: 'Choose a file' });
  revalidatePath('/admin/syndication/partner'); back(fd, { ok: 'Document uploaded' });
}

export async function deletePartnerDoc(fd) {
  const { sb } = await roleIn(['owner', 'accounting']);
  const { data: d } = await sb.from('partner_docs').select('file_path').eq('id', fd.get('doc_id')).maybeSingle();
  if (d) { await sb.storage.from('partner-docs').remove([d.file_path]); await sb.from('partner_docs').delete().eq('id', fd.get('doc_id')); }
  revalidatePath('/admin/syndication/partner'); back(fd, { ok: 'Document deleted' });
}

export async function saveFundingAccount(fd) {
  const { sb } = await roleIn(['owner', 'accounting']);
  const row = { name: String(fd.get('name') || '').trim(), bank_name: fd.get('bank_name') || null, last4: String(fd.get('last4') || '').replace(/\D/g, '').slice(-4) || null,
    purpose: fd.get('purpose') || null, gl_code: fd.get('gl_code') || null, active: fd.get('active') !== 'no' };
  const go = (m) => redirect('/admin/syndication?tab=contributions&' + new URLSearchParams(m));
  if (!row.name || (row.last4 && row.last4.length !== 4)) go({ err: 'Give the account a name (and the last 4 digits, if you add them)' });
  const r = fd.get('id') ? await sb.from('funding_accounts').update(row).eq('id', fd.get('id')) : await sb.from('funding_accounts').insert(row);
  if (r.error) go({ err: r.error.message });
  revalidatePath('/admin/syndication'); go({ ok: 'Bank account saved' });
}

/* Builds an ACH credit file paying the ticked syndicator payouts (drafts) and broker commissions, under the chosen funder batch.
   Payouts are marked paid and broker payments recorded, each with its trace number, and the file's totals are kept. */
export async function buildPartnerAch(_prev, fd) {
  try {
    const { sb } = await roleIn(['owner', 'accounting']);
    const eff = fd.get('effective'); if (!/^\d{4}-\d{2}-\d{2}$/.test(eff || '')) return { error: 'Pick the effective date' };
    const payoutIds = fd.getAll('payout'); const brokerItems = fd.getAll('broker').map((v) => { const [broker_id, kind, draw_id, amount] = String(v).split('|'); return { broker_id, kind, draw_id: draw_id || null, amount: Number(amount) }; });
    if (!payoutIds.length && !brokerItems.length) return { error: 'Tick at least one payment' };
    const [{ data: s }, { data: o }, { data: payouts }, { data: banks }, { data: synds }, { data: brokers }] = await Promise.all([
      sb.from('ach_settings').select('*').eq('id', 1).single(), sb.from('ach_originators').select('*').eq('code', fd.get('originator')).maybeSingle(),
      payoutIds.length ? sb.from('payouts').select('*').in('id', payoutIds).eq('status', 'draft') : Promise.resolve({ data: [] }),
      sb.from('partner_bank_accounts').select('id,syndicator_id,broker_id').eq('active', true), sb.from('syndicators').select('id,name'), sb.from('brokers').select('id,name')]);
    if (!settingsReady({ ...s, company_id: o?.company_id || s?.company_id })) return { error: 'Fill in ACH settings first.' };
    if (!o) return { error: 'Pick the funder batch the payments go out under' };
    const bankOf = (col, id) => (banks || []).find((b) => b[col] === id);
    const need = [...(payouts || []).map((p) => bankOf('syndicator_id', p.syndicator_id)), ...brokerItems.map((b) => bankOf('broker_id', b.broker_id))];
    const missing = need.map((b, i) => (b ? null : i)).filter((x) => x != null);
    if (missing.length) return { error: 'Some payees have no bank account on file. Add it on their page first.' };
    const { data: nums, error: ne } = await sb.rpc('partner_bank_numbers', { ids: [...new Set(need.map((b) => b.id))], purpose: 'Partner payout ACH file' });
    if (ne) return { error: ne.message };
    const N = Object.fromEntries((nums || []).map((n) => [n.id, n]));
    const sName = Object.fromEntries((synds || []).map((x) => [x.id, x.name])), bName = Object.fromEntries((brokers || []).map((x) => [x.id, x.name]));
    const entry = (bank, amount, name, indId) => { const n = N[bank.id]; return { routing: n.routing, account: n.account_number, type: n.acct_type, amount, name: (n.holder || name).slice(0, 22), indId: indId.slice(0, 15) }; };
    const sEntries = (payouts || []).filter((p) => Number(p.net) > 0).map((p) => ({ ...entry(bankOf('syndicator_id', p.syndicator_id), Number(p.net), sName[p.syndicator_id], 'SYN' + p.week_ending.replace(/-/g, '')), payout: p }));
    const bEntries = brokerItems.filter((b) => b.amount > 0).map((b) => ({ ...entry(bankOf('broker_id', b.broker_id), b.amount, bName[b.broker_id], 'COMM' + eff.replace(/-/g, '')), item: b }));
    const batches = [sEntries.length && { companyName: o.company_name, companyId: o.company_id, sec: o.sec || 'CCD', desc: 'SYNDPAYOUT', credit: true, entries: sEntries },
      bEntries.length && { companyName: o.company_name, companyId: o.company_id, sec: o.sec || 'CCD', desc: 'COMMISSION', credit: true, entries: bEntries }].filter(Boolean);
    const start = s.next_trace || 1;
    const f = buildFile({ odfiRouting: s.odfi_routing, odfiName: s.odfi_name, immOrigin: s.imm_origin || o.company_id, originName: s.origin_name, refCode: s.file_ref ?? '', fileDate: todayNY(), hhmm: nowNY(),
      effective: eff, addenda: s.addenda !== false, startSeq: start }, batches);
    if (f.bad) return { error: 'File failed its format check; nothing was saved.' };
    const { data: file, error: fe } = await sb.from('ach_files').insert({ source: 'Syndicator and broker payments', effective: eff, entries: f.totals.count, debit_total: 0, credit_total: f.totals.credit,
      first_trace: start, last_trace: f.nextSeq - 1, batches: f.totals.batches.map((b) => ({ desc: b.desc, companyName: b.companyName, count: b.count, total: b.total })) }).select('id').single();
    if (fe) return { error: fe.message };
    await sb.from('ach_settings').update({ next_trace: f.nextSeq }).eq('id', 1);
    for (const e of sEntries) await sb.from('payouts').update({ status: 'paid', paid_date: eff, trace: e.trace, ref: 'ACH ' + e.trace, ach_file_id: file.id }).eq('id', e.payout.id);
    for (const e of bEntries) await sb.from('broker_payments').insert({ broker_id: e.item.broker_id, kind: e.item.kind, draw_id: e.item.draw_id, amount: e.item.amount, pay_date: eff, trace: e.trace, ref: 'ACH ' + e.trace, ach_file_id: file.id });
    revalidatePath('/admin/syndication'); revalidatePath('/admin/accounting');
    return { ok: `ACH file built: ${f.totals.count} credit${f.totals.count === 1 ? '' : 's'}, $${f.totals.credit.toFixed(2)}. Payouts are marked paid and commissions recorded.`, file: f.text, name: `ACH-partners-${eff}.txt`,
      totals: f.totals };
  } catch (e) { return { error: errMsg(e) }; }
}

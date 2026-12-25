'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { staffOnly } from './guard';
import { makeContract, sendContractNow } from '@/lib/contract-make';

const CAN = ['owner', 'accounting', 'underwriting', 'servicing'];
const back = (id, msg) => redirect(`/admin/accounts/${id}?${new URLSearchParams(msg)}#contracts`);
const str = (fd, k, max = 200) => String(fd.get(k) || '').trim().slice(0, max);

async function writer() {
  const w = await staffOnly();
  if (!CAN.includes(w.profile?.role)) redirect('/admin?err=' + encodeURIComponent('Your login can’t prepare contracts.'));
  return w;
}

// Cross-collateral (entity guarantor) list and state of organization, kept on the deal.
export async function saveCrossEntities(fd) {
  const { sb } = await writer(); const id = str(fd, 'account_id', 60);
  let list = [];
  try { list = JSON.parse(String(fd.get('entities') || '[]')); } catch { back(id, { err: 'Could not read the entity list.' }); }
  const seen = new Set();
  const clean = (Array.isArray(list) ? list : []).map((e) => ({ name: String(e?.name || e || '').replace(/\s+/g, ' ').trim().slice(0, 120), status: String(e?.status || '').slice(0, 30), state: String(e?.state || '').slice(0, 30), type: String(e?.type || '').slice(0, 60) }))
    .filter((e) => e.name && !seen.has(e.name.toUpperCase()) && seen.add(e.name.toUpperCase())).slice(0, 40);
  const { error } = await sb.from('accounts').update({ cross_entities: clean, org_state: str(fd, 'org_state', 40) || null }).eq('id', id);
  revalidatePath(`/admin/accounts/${id}`);
  back(id, error ? { err: error.message } : { ok: `Saved ${clean.length} cross-collateral ${clean.length === 1 ? 'entity' : 'entities'}.` });
}

// Fills counsel's template from the deal and saves it as a draft on the deal.
export async function generateContract(fd) {
  const { sb, profile } = await writer(); const id = str(fd, 'account_id', 60);
  const signers = [1, 2].map((n) => ({ name: str(fd, `s${n}_name`, 100), title: str(fd, `s${n}_title`, 80), email: str(fd, `s${n}_email`, 120).toLowerCase() }));
  const terms = Object.fromEntries(['facilityFee', 'depositBaseline', 'depositCount', 'dscr', 'daca', 'riders', 'otherFees', 'payoff', 'defaultRate', 'lateFees', 'prepay', 'purchasePct']
    .map((k) => [k, str(fd, 't_' + k, 160)]).filter(([, v]) => v));
  const num = (k) => { const v = str(fd, k, 30).replace(/[$,%\s]/g, ''); return v === '' || isNaN(v) ? null : Number(v); };
  const epo = [1, 2, 3].map((n) => ({ days: num(`e${n}_days`), factor: num(`e${n}_factor`), discountPct: num(`e${n}_off`) })).filter((t) => t.days > 0 && (t.factor > 0 || t.discountPct > 0));
  const r = await makeContract(sb, profile, id, { kind: str(fd, 'kind', 30), date: str(fd, 'date', 10), drawId: str(fd, 'draw_id', 60) || null, signers, terms, orgState: str(fd, 'org_state', 40),
    epo, epoOverride: !!fd.get('epo_override'), brokerComp: num('broker_comp'), avgRevenue: num('avg_revenue') });
  if (r.err) back(id, { err: r.err });
  revalidatePath(`/admin/accounts/${id}`);
  back(id, { ok: `Draft created: ${r.title}. Open it to check, then click Send to client.${r.note}` });
}

// Makes the draft visible in the client's portal and emails the signers and the deal's portal logins.
export async function sendContract(fd) {
  const { sb } = await writer(); const id = str(fd, 'account_id', 60), cid = str(fd, 'contract_id', 60);
  const r = await sendContractNow(sb, id, cid);
  revalidatePath(`/admin/accounts/${id}`);
  back(id, r.err ? { err: r.err } : { ok: r.msg });
}

export async function voidContract(fd) {
  const { sb } = await writer(); const id = str(fd, 'account_id', 60), cid = str(fd, 'contract_id', 60);
  const reason = str(fd, 'reason', 200);
  const { data: c } = await sb.from('contracts').select('id,status,file_path').eq('id', cid).eq('account_id', id).maybeSingle();
  if (!c) back(id, { err: 'Contract not found.' });
  if (c.status === 'draft') { // never sent: delete it outright
    await sb.storage.from('deal-docs').remove([c.file_path]);
    const { error } = await sb.from('contracts').delete().eq('id', cid);
    revalidatePath(`/admin/accounts/${id}`); back(id, error ? { err: error.message } : { ok: 'Draft deleted.' });
  }
  const { error } = await sb.from('contracts').update({ status: 'void', voided_at: new Date().toISOString(), void_reason: reason || null }).eq('id', cid);
  revalidatePath(`/admin/accounts/${id}`);
  back(id, error ? { err: error.message } : { ok: 'Contract voided. The client no longer sees it.' });
}

// Remakes a draft from the deal as it is now (after adding the bank account, an SSN or revenue), with the same
// agreement, advance, signers and early payoff; the old draft (and its disclosure, calculator and addendum) is removed.
export async function remakeContract(fd) {
  const { sb, profile } = await writer(); const id = str(fd, 'account_id', 60), cid = str(fd, 'contract_id', 60);
  const { data: c } = await sb.from('contracts').select('*').eq('id', cid).eq('account_id', id).maybeSingle();
  if (!c || c.status !== 'draft') back(id, { err: 'Only a draft can be remade.' });
  if (!c.draw_id) back(id, { err: 'This draft isn’t tied to a booked advance (a renewal offer): send a new renewal offer instead.' });
  const { data: run } = c.run_id ? await sb.from('contracts').select('*').eq('run_id', c.run_id).eq('account_id', id) : { data: [c] };
  const first = (run || []).find((x) => x.inputs) || c, inp = first.inputs || {};
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const r = await makeContract(sb, profile, id, { kind: first.kind, date: inp.date && inp.date >= today ? inp.date : today, drawId: c.draw_id, signers: c.signers || [], orgState: inp.business?.orgState || '',
    terms: inp.prior ? { payoff: String(inp.prior) } : {}, epo: inp.epo || [], brokerComp: inp.brokerComp || null, avgRevenue: null });
  if (r.err) back(id, { err: 'Not remade: ' + r.err });
  const old = (run || [c]).filter((x) => x.status === 'draft');
  const paths = old.flatMap((x) => [x.file_path, ...(x.attachments || []).map((y) => y.path)]).filter(Boolean);
  if (paths.length) await sb.storage.from('deal-docs').remove(paths);
  await sb.from('contracts').delete().in('id', old.map((x) => x.id));
  revalidatePath(`/admin/accounts/${id}`);
  back(id, { ok: `Remade: ${r.title}. Check it, then click Send to client.${r.note}` });
}

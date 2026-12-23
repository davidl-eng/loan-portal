'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { staffOnly } from './guard';
import { loadOne, loadBrands } from '@/lib/data';
import { contractData, buildContract, sha256hex, KINDS, BRAND_KINDS, kindsFor } from '@/lib/contracts.mjs';
import { buildBrandContract, BRAND_FORMS } from '@/lib/brandcontracts.mjs';
import { emailPeople } from '@/lib/notify';

const CAN = ['owner', 'accounting', 'underwriting', 'servicing'];
const back = (id, msg) => redirect(`/admin/accounts/${id}?${new URLSearchParams(msg)}#contracts`);
const str = (fd, k, max = 200) => String(fd.get(k) || '').trim().slice(0, max);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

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
  const kind = KINDS[str(fd, 'kind', 30)] ? str(fd, 'kind', 30) : null;
  if (!kind) back(id, { err: 'Choose which agreement to generate.' });
  if (!kindsFor((await loadBrands(sb)).map((b) => b.code)).includes(kind)) back(id, { err: 'That agreement belongs to a brand your login can’t use.' });
  const date = str(fd, 'date', 10); if (!isDate(date)) back(id, { err: 'Enter the agreement date.' });
  const r = await loadOne(sb, id); if (!r) back(id, { err: 'Deal not found.' });
  const a = r.a, drawId = str(fd, 'draw_id', 60) || null;
  if (kind === 'loan_confirmation' && !drawId) back(id, { err: 'A loan confirmation is for one draw: choose the draw.' });
  if (BRAND_KINDS.includes(kind) && !drawId) back(id, { err: 'A brand agreement is filled from one draw or advance: choose it.' });
  const signers = [1, 2].map((n) => ({ name: str(fd, `s${n}_name`, 100), title: str(fd, `s${n}_title`, 80), email: str(fd, `s${n}_email`, 120).toLowerCase() })).filter((s) => s.name);
  if (!signers.length) back(id, { err: 'Enter who signs (signer 1).' });
  if (signers.some((s) => s.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email))) back(id, { err: 'Check the signer email addresses.' });

  // bank details for the ACH pages: numbers only for logins allowed to see them (owner, accounting)
  const { data: disp } = await sb.from('account_bank_display').select('id,bank_name,last4,is_primary').eq('account_id', id);
  const primary = (disp || []).find((b) => b.is_primary) || disp?.[0];
  let bank = primary ? { bank: primary.bank_name, account: primary.last4 ? `ending ${primary.last4}` : '' } : null, numbersNote = '';
  if (primary) {
    const { data: nums, error } = await sb.rpc('bank_numbers', { ids: [id], purpose: 'Contract generated' });
    const b = !error && (nums || []).find((x) => x.id === primary.id);
    if (b) bank = { bank: primary.bank_name, holder: b.holder, routing: b.routing, account: b.account_number, type: b.acct_type };
    else numbersNote = ' Routing and account numbers were left off: only owner or accounting logins can put them in.';
  }
  const terms = Object.fromEntries(['facilityFee', 'depositBaseline', 'depositCount', 'dscr', 'daca', 'riders', 'otherFees', 'payoff', 'defaultRate', 'lateFees', 'prepay', 'purchasePct']
    .map((k) => [k, str(fd, 't_' + k, 160)]).filter(([, v]) => v));
  const D = contractData(a, { kind, drawId, date, signers, bank, terms, orgState: str(fd, 'org_state', 40) });

  const brandForm = BRAND_KINDS.includes(kind);
  const { data: tpl, error: te } = await sb.storage.from('deal-docs').download(brandForm ? BRAND_FORMS[kind].file : `templates/${kind === 'mca' ? 'mca' : 'loan'}.pdf`);
  if (te || !tpl) back(id, { err: 'Could not load the agreement template: ' + (te?.message || 'missing') });
  let bytes, signMap = null, brandTitle = '';
  try {
    const raw = new Uint8Array(await tpl.arrayBuffer());
    if (brandForm) ({ bytes, signMap, title: brandTitle } = await buildBrandContract(raw, kind, D));
    else bytes = await buildContract(raw, D);
  } catch (e) { back(id, { err: 'Could not build the contract: ' + e.message }); }
  const sha = await sha256hex(bytes), cid = crypto.randomUUID(), path = `contracts/${id}/${cid}.pdf`;
  const up = await sb.storage.from('deal-docs').upload(path, bytes, { contentType: 'application/pdf' });
  if (up.error) back(id, { err: 'Could not save the contract: ' + up.error.message });
  const title = brandForm ? `${kind[0].toUpperCase() + kind.slice(1)} ${brandTitle}` : kind === 'loan_confirmation' ? `Loan Confirmation ${D.loan?.number || ''}` : kind === 'mca' ? 'MCA Line of Credit Agreement' : 'Master Business Line of Credit and Security Agreement';
  const { error } = await sb.from('contracts').insert({ id: cid, account_id: id, draw_id: drawId, kind, title, file_path: path, sha256: sha, signers, sign_map: signMap, created_by: profile.email });
  if (error) { await sb.storage.from('deal-docs').remove([path]); back(id, { err: error.message }); }
  revalidatePath(`/admin/accounts/${id}`);
  back(id, { ok: `Draft created: ${title}. Open it to check, then click Send to client.${numbersNote}` });
}

// Makes the draft visible in the client's portal and emails the signers and the deal's portal logins.
export async function sendContract(fd) {
  const { sb } = await writer(); const id = str(fd, 'account_id', 60), cid = str(fd, 'contract_id', 60);
  const { data: c } = await sb.from('contracts').select('*').eq('id', cid).eq('account_id', id).maybeSingle();
  if (!c || c.status !== 'draft') back(id, { err: 'Only a draft can be sent.' });
  const { error } = await sb.from('contracts').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', cid);
  if (error) back(id, { err: error.message });
  const { data: logins } = await sb.from('profiles').select('email').eq('role', 'customer').eq('account_id', id);
  const { data: acct } = await sb.from('accounts').select('brand').eq('id', id).maybeSingle();
  const { data: br } = acct?.brand ? await sb.from('brands').select('name').eq('code', acct.brand).maybeSingle() : { data: null };
  const from = br?.name || 'Trueline Capital';
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
  const to = [...(c.signers || []).map((s) => s.email), ...(logins || []).map((p) => p.email)];
  const m = await emailPeople(to, `Please sign: ${c.title}`, ['Hello,', `Your ${c.title} from ${from} is ready to review and sign.`, 'Sign in to the portal, open Documents to sign, read the agreement, then type your name to sign it.'], `${site}/portal#sign`, 'Review and sign');
  revalidatePath(`/admin/accounts/${id}`);
  back(id, { ok: `Sent. The client sees it in their portal under Documents to sign.${m.sent ? ` Emailed ${m.n} ${m.n === 1 ? 'person' : 'people'}.` : ` No email went out (${m.why}).`}${(logins || []).length ? '' : ' This deal has no customer login yet: invite one on the People page.'}` });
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

import 'server-only';
import { loadOne, loadBrands } from '@/lib/data';
import { contractData, buildContract, sha256hex, KINDS, BRAND_KINDS, kindsFor } from '@/lib/contracts.mjs';
import { buildBrandContract, BRAND_FORMS } from '@/lib/brandcontracts.mjs';
import { emailPeople } from '@/lib/notify';
import { makeBrandSet } from '@/lib/docpack/make';

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

// Fills counsel's or the brand's template from the deal and saves it as a draft. Returns { err } or { cid, title, note }.
// Used by the deal's Contracts section and by New account (generate before the deal page opens).
// preview: { account, bank, banks, ssns } - the deal as typed on New account; builds the main contract only, saves nothing, returns { bytes, title, notes, others }.
// preview: { account, save: true } - a saved deal with an extra advance not booked yet (a renewal offer): full set saved, not tied to a draw.
export async function makeContract(sb, profile, id, { kind, date, drawId = null, signers = [], terms = {}, orgState = '', epo = [], epoOverride = false, brokerComp = null, avgRevenue = null }, preview = null) {
  if (!KINDS[kind]) return { err: 'Choose which agreement to generate.' };
  if (!kindsFor((await loadBrands(sb)).map((b) => b.code)).includes(kind)) return { err: 'That agreement belongs to a brand your login can’t use.' };
  if (!isDate(date)) return { err: 'Enter the agreement date.' };
  const fake = !!preview && !preview.save;
  const r = preview?.account ? { a: preview.account } : await loadOne(sb, id); if (!r) return { err: 'Deal not found.' };
  const a = r.a;
  if (kind === 'loan_confirmation' && !drawId) return { err: 'A loan confirmation is for one draw: choose the draw.' };
  if (BRAND_KINDS.includes(kind) && !drawId) return { err: 'A brand agreement is filled from one draw or advance: choose it.' };
  signers = signers.filter((s) => s.name);
  if (!signers.length) return { err: 'Enter who signs (signer 1).' };
  if (signers.some((s) => s.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.email))) return { err: 'Check the signer email addresses.' };
  // owners' SSNs (saved apart, read through an audited function) go on the signer matching that owner's name
  const { data: ss } = fake ? { data: null } : await sb.rpc('owner_ssns_for', { acc: id, purpose: 'Contract generated' });
  const ssnOf = fake ? preview.ssns || {} : Object.fromEntries((ss || []).map((x) => [x.slot, x.ssn]));
  signers = signers.map((s) => { const i = (a.owners || []).findIndex((o) => o.name && o.name.toLowerCase() === s.name.toLowerCase()); return { ...s, ssn: (i >= 0 && ssnOf[i + 1]) || '' }; });

  // bank details for the ACH pages: numbers only for logins allowed to see them (owner, accounting)
  const { data: disp } = fake ? { data: [] } : await sb.from('account_bank_display').select('id,bank_name,last4,is_primary').eq('account_id', id);
  const primary = (disp || []).find((b) => b.is_primary) || disp?.[0];
  let bank = fake ? preview.bank || null : primary ? { bank: primary.bank_name, account: primary.last4 ? `ending ${primary.last4}` : '' } : null, note = '';
  if (primary) {
    const { data: nums, error } = await sb.rpc('bank_numbers', { ids: [id], purpose: 'Contract generated' });
    const b = !error && (nums || []).find((x) => x.id === primary.id);
    if (b) bank = { bank: primary.bank_name, holder: b.holder, routing: b.routing, account: b.account_number, type: b.acct_type };
    else note = ' Routing and account numbers were left off: only owner or accounting logins can put them in.';
  }
  const brandForm = BRAND_KINDS.includes(kind);
  if (brandForm) { // Orange, Epic, Montium, Fantastic: the contracts team's document package
    const { data: nums } = primary ? await sb.rpc('bank_numbers', { ids: [id], purpose: 'Contract generated' }) : { data: null };
    const byId = Object.fromEntries((nums || []).map((b) => [b.id, b]));
    const banks = fake ? preview.banks || [] : [...(disp || [])].sort((x, y) => (y.is_primary ? 1 : 0) - (x.is_primary ? 1 : 0)).map((b) => ({ bank: b.bank_name, routing: byId[b.id]?.routing || '', account: byId[b.id]?.account_number || '' }));
    if (brokerComp == null) { // the deal's upfront broker commission on this advance
      const { data: B } = await sb.from('brokers').select('id,upfront_pct');
      const up = Object.fromEntries((B || []).map((b) => [b.id, Number(b.upfront_pct || 0)]));
      const d = a.draws.find((x) => x.id === drawId);
      brokerComp = d ? Math.round((a.brokers || []).filter((b) => !b.drawId || b.drawId === drawId).reduce((t, b) => t + (b.onLimit ? Number(a.limit || 0) : d.amount) * (b.up ?? up[b.brokerId] ?? 0), 0) * 100) / 100 : 0;
    }
    const r2 = await makeBrandSet(sb, profile, a, { kind, date, drawId, signers, banks, terms, orgState, epo, epoOverride, brokerComp, avgRevenue, brands: await loadBrands(sb), preview: fake, saveDrawId: preview?.save ? null : drawId });
    if (r2.err || fake) return r2;
    return { cid: r2.cid, cids: r2.cids, title: r2.title, note: r2.note + note };
  }
  const D = contractData(a, { kind, drawId, date, signers, bank, terms, orgState });
  const { data: tpl, error: te } = await sb.storage.from('deal-docs').download(brandForm ? BRAND_FORMS[kind].file : `templates/${kind === 'mca' ? 'mca' : 'loan'}.pdf`);
  if (te || !tpl) return { err: 'Could not load the agreement template: ' + (te?.message || 'missing') };
  let bytes, signMap = null, brandTitle = '';
  try {
    const raw = new Uint8Array(await tpl.arrayBuffer());
    if (brandForm) ({ bytes, signMap, title: brandTitle } = await buildBrandContract(raw, kind, D));
    else bytes = await buildContract(raw, D);
  } catch (e) { return { err: 'Could not build the contract: ' + e.message }; }
  const ptitle = brandForm ? `${kind[0].toUpperCase() + kind.slice(1)} ${brandTitle}` : kind === 'loan_confirmation' ? `Loan Confirmation ${D.loan?.number || ''}` : kind === 'mca' ? 'MCA Line of Credit Agreement' : 'Master Business Line of Credit and Security Agreement';
  if (fake) return { bytes, title: ptitle, notes: note ? [note.trim()] : [], others: [] };
  const sha = await sha256hex(bytes), cid = crypto.randomUUID(), path = `contracts/${id}/${cid}.pdf`;
  const up = await sb.storage.from('deal-docs').upload(path, bytes, { contentType: 'application/pdf' });
  if (up.error) return { err: 'Could not save the contract: ' + up.error.message };
  const title = brandForm ? `${kind[0].toUpperCase() + kind.slice(1)} ${brandTitle}` : kind === 'loan_confirmation' ? `Loan Confirmation ${D.loan?.number || ''}` : kind === 'mca' ? 'MCA Line of Credit Agreement' : 'Master Business Line of Credit and Security Agreement';
  const { error } = await sb.from('contracts').insert({ id: cid, account_id: id, draw_id: preview?.save ? null : drawId, kind, title, file_path: path, sha256: sha, signers, sign_map: signMap, created_by: profile.email });
  if (error) { await sb.storage.from('deal-docs').remove([path]); return { err: error.message }; }
  return { cid, title, note };
}

// Makes a draft visible in the client's portal and emails the signers and the deal's portal logins. Returns { err } or { msg }.
export async function sendContractNow(sb, id, cid) {
  const { data: c } = await sb.from('contracts').select('*').eq('id', cid).eq('account_id', id).maybeSingle();
  if (!c || c.status !== 'draft') return { err: 'Only a draft can be sent.' };
  const { error } = await sb.from('contracts').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', cid);
  if (error) return { err: error.message };
  const { data: logins } = await sb.from('profiles').select('email').eq('role', 'customer').eq('account_id', id);
  const { data: acct } = await sb.from('accounts').select('brand').eq('id', id).maybeSingle();
  const { data: br } = acct?.brand ? await sb.from('brands').select('name').eq('code', acct.brand).maybeSingle() : { data: null };
  const from = br?.name || 'Trueline Capital';
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
  const to = [...(c.signers || []).map((s) => s.email), ...(logins || []).map((p) => p.email)];
  const m = await emailPeople(to, `Please sign: ${c.title}`, ['Hello,', `Your ${c.title} from ${from} is ready to review and sign.`, 'Sign in to the portal, open Documents to sign, read the agreement, then type your name to sign it.'], `${site}/portal#sign`, 'Review and sign');
  return { msg: `Sent. The client sees it in their portal under Documents to sign.${m.sent ? ` Emailed ${m.n} ${m.n === 1 ? 'person' : 'people'}.` : ` No email went out (${m.why}).`}${(logins || []).length ? '' : ' This deal has no customer login yet: invite one on the People page.'}` };
}

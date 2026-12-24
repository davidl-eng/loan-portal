import 'server-only';
// Brand paper (Orange, Epic, Montium, Fantastic) for a deal, made with the contracts team's document package:
// the contract (and Connecticut's second contract), the early payoff addendum, and the state disclosure with its
// calculator. Each signed document is saved as a draft contract; the person who made it reviews the notes, then sends.
import { documentSet, money, mdy } from './core.mjs';
import { fillForm, addAchPage } from './pdf.mjs';
import { funderOf, disclosureValues, mergeDocx, fillCalculator } from './disclosure.mjs';
import { buildLetter } from '../letters.mjs';
import { contractData, sha256hex } from '../contracts.mjs';

const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TITLES = { orange: 'Orange Revenue Purchase Agreement', california: 'Orange Revenue Purchase Agreement (California)', epic: 'Epic Revenue Purchase Agreement',
  montium: 'Montium Revenue Purchase Agreement', fantastic_rpa: 'Fantastic Revenue Purchase Agreement', fantastic_loan: 'Fantastic Business Loan Agreement' };
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const mask = (n) => (n ? `ending ${String(n).slice(-4)}` : '');

// The deal facts the package needs, from the deal record. opts: { kind, date, drawId, signers, banks, terms, orgState, epo, brokerComp }
export function packInput(a, opts) {
  const D = contractData(a, { kind: opts.kind, drawId: opts.drawId, date: opts.date, signers: opts.signers, terms: opts.terms, orgState: opts.orgState });
  const d = (a.draws || []).find((x) => x.id === opts.drawId) || {};
  const L = D.loan || {}, T = opts.terms || {};
  const own = (n) => (a.owners || []).find((o) => o.name && n && o.name.toLowerCase() === n.toLowerCase()) || {};
  const ents = (a.crossEntities || []).map((e) => (typeof e === 'string' ? { name: e } : e)).filter((e) => e.name);
  const freq = a.payFreq === 'daily' ? 'daily' : a.payFreq === 'biweekly' ? 'biweekly' : 'weekly';
  const pct = String(T.purchasePct || '').replace(/[%\s]/g, '');
  return {
    brand: opts.kind, date: opts.date, price: L.amount, factor: L.factor || null, n: L.count || null, payment: d.payAmt || null, freq,
    weekday: freq === 'daily' ? null : DAY[a.payDay] || null,
    // the fee as a % when the deal's fee is exactly that % of the price (Epic prints the halves as %), else in dollars
    feePct: d.feePct != null && Math.abs(L.amount * d.feePct - (L.fee || 0)) < 0.01 ? Math.round(d.feePct * 1e6) / 1e4 : null, feeAmount: L.fee || 0,
    prior: Number(String(T.payoff || '').replace(/[$,\s]/g, '')) || 0, avgRevenue: Number(opts.avgRevenue) || a.monthlyRevenue || null, specifiedPct: pct && !isNaN(pct) ? Number(pct) : null,
    roundUp: false, brokerComp: Number(opts.brokerComp) || 0, epo: opts.epo || [], noSsnNote: false,
    business: { legal: a.legalName || a.name, dba: a.dba, ein: a.ein, entityType: a.entityType, orgState: opts.orgState || a.orgState || a.state, street: a.address, city: a.city, state: a.state, zip: a.zip,
      phone: a.phone || a.cell, email: a.email },
    owners: (opts.signers || []).filter((s) => s.name).slice(0, 2).map((s) => { const o = own(s.name); return { name: s.name, address: { street: o.address || '', city: o.city || '', state: o.state || '', zip: o.zip || '' }, phone: o.cell || s.cell || '', email: s.email || o.email || '', ssn: s.ssn || '' }; }),
    banks: opts.banks || [], entities: ents.map((e) => ({ name: e.name, address: e.address || '', ein: e.ein || '' })),
  };
}

export async function makeBrandSet(sb, profile, a, opts) {
  const input = packInput(a, opts);
  if (!input.price) return { err: 'Choose the advance (or draw) the agreement is for: the purchase price comes from it.' };
  let set;
  try { set = documentSet(input, { epoOverride: !!opts.epoOverride }); } catch (e) { return { err: e.message }; }
  const { deal, fields, notes } = set;
  const brands = opts.brands || [];
  const brandRec = brands.find((b) => b.code === deal.paper) || { code: deal.paper, name: deal.paper };
  const funder = funderOf(deal.paper, brandRec, notes);
  if (deal.paper !== opts.kind) notes.unshift(`Made on ${brandRec.name || deal.paper} paper, not ${opts.kind}: see the first note.`);
  const runId = crypto.randomUUID(), made = [], attachments = [], uploaded = [];
  const load = async (name) => { const { data, error } = await sb.storage.from('deal-docs').download(`templates/pkg/${name}`); if (error || !data) throw new Error(`Template ${name} is missing from storage.`); return new Uint8Array(await data.arrayBuffer()); };
  const save = async (path, bytes, type) => { const up = await sb.storage.from('deal-docs').upload(path, bytes, { contentType: type }); if (up.error) throw new Error('Could not save a document: ' + up.error.message); uploaded.push(path); };
  try {
    let mainSha = null;
    if (opts.preview) { // the main contract only, nothing saved; list what else Create will make
      const doc = set.docs.find((d) => d.kind === 'contract');
      const r = await fillForm(await load(doc.template), doc.template, doc.values, { title: doc.name.replace(/\.pdf$/, ''), twoSigners: (opts.signers || []).filter((s) => s.name).length > 1 });
      let bytes = r.bytes;
      if (deal.otherBanks.length) bytes = await addAchPage(bytes, { merchant: fields['COMPANY NAME'], banks: deal.otherBanks, brandName: funder.name || brandRec.legal_name || brandRec.name });
      return { bytes, signMap: r.signMap, title: TITLES[deal.form], notes, others: set.docs.filter((d) => d !== doc).map((d) => d.name) };
    }
    for (const doc of set.docs) {
      if (doc.kind === 'calculator' || doc.kind === 'disclosure') {
        const path = `contracts/${a.id}/${runId}/${doc.name.replace(/[^\w .&()-]/g, '')}`;
        if (doc.kind === 'calculator') await save(path, fillCalculator(await load(doc.template), { ...doc.values, cells: { ...doc.values.cells, ...(funder.name ? { Q7: funder.name } : {}), ...(funder.address ? { Q8: funder.address } : {}), ...(funder.phone ? { Q9: funder.phone } : {}), ...(funder.email ? { Q10: funder.email } : {}) } }), XLSX);
        else {
          const v = doc.values, vals = disclosureValues(v.deal, v.f, v.apr, v.brand, funder);
          const r = mergeDocx(await load(doc.template), vals, { brand: v.brand, state: v.state });
          if (r.missing.length) notes.push(`Disclosure: no value for ${r.missing.join(', ')} - left as is; check.`);
          await save(path, r.bytes, DOCX);
        }
        attachments.push({ name: doc.name, path, kind: doc.kind });
        continue;
      }
      let bytes, signMap = null, tsha = null;
      if (doc.kind === 'epo_letter') {
        const v = doc.values;
        const { data: logo } = await sb.storage.from('deal-docs').download(`templates/logos/${brandRec.code}.png`);
        bytes = await buildLetter('epo', brandRec, { merchant: v.merchant, date: opts.date, withContract: true, priceText: v.price, rtrText: v.payback, pct: v.specified, freq: v.unit, payText: v.payment, tiers: v.tiers.map((t) => ({ days: t.days, amountText: t.amount })) },
          logo ? new Uint8Array(await logo.arrayBuffer()) : null);
        signMap = { sig: { 0: [], 1: [] }, date: { 0: [], 1: [] }, initials: { 0: [] } };
      } else {
        const tpl = await load(doc.template); tsha = await sha256hex(tpl);
        const r = await fillForm(tpl, doc.template, doc.values, { title: `${doc.name.replace(/\.pdf$/, '')}`, twoSigners: (opts.signers || []).filter((s) => s.name).length > 1 });
        bytes = r.bytes; signMap = r.signMap;
        if (doc.kind === 'contract' && !made.length && deal.otherBanks.length) bytes = await addAchPage(bytes, { merchant: fields['COMPANY NAME'], banks: deal.otherBanks, brandName: funder.name || brandRec.legal_name || brandRec.name });
      }
      const cid = crypto.randomUUID(), path = `contracts/${a.id}/${cid}.pdf`;
      await save(path, bytes, 'application/pdf');
      const ct = doc.template === 'epic_ct_rpa_blank.pdf' || doc.template === 'fantastic_ct_rpa_blank.pdf';
      const title = doc.kind === 'contract' ? `${TITLES[deal.form]}${ct ? ' (Connecticut)' : ''}` : `${(brandRec.name || deal.paper).replace(/ (Advance|Funding).*$/, '')} Early Payoff Addendum`;
      if (!made.length) mainSha = tsha;
      made.push({ id: cid, account_id: a.id, draw_id: opts.saveDrawId !== undefined ? opts.saveDrawId : opts.drawId, kind: deal.paper, title, file_path: path, sha256: await sha256hex(bytes), signers: opts.signers.filter((s) => s.name).slice(0, doc.kind === 'contract' ? 2 : 1),
        sign_map: signMap, created_by: profile.email, run_id: runId, template_sha: tsha });
    }
    const safeInput = { ...input, banks: input.banks.map((b) => ({ bank: b.bank, routing: b.routing ? 'on file' : '', account: mask(b.account) })),
      owners: input.owners.map((o) => ({ ...o, ssn: o.ssn ? 'ending ' + o.ssn.slice(-4) : '' })) };
    made[0].notes = notes; made[0].inputs = { ...safeInput, form: deal.form, math: { price: deal.price, payback: deal.payback, payment: deal.payment, n: deal.n, fees: deal.fees, net: deal.net, specified: deal.specified }, templateSha: mainSha };
    made[0].attachments = attachments;
    const { error } = await sb.from('contracts').insert(made);
    if (error) throw new Error(error.message);
  } catch (e) {
    if (uploaded.length) await sb.storage.from('deal-docs').remove(uploaded);
    return { err: 'Could not make the documents: ' + e.message };
  }
  const titles = made.map((m) => m.title);
  return { cid: made[0].id, cids: made.map((m) => m.id), title: titles.join(', ') + (attachments.length ? ` + ${attachments.length === 2 ? 'state disclosure and calculator' : attachments.map((x) => x.name).join(', ')}` : ''), notes,
    note: notes.length ? ` ${notes.length} thing${notes.length === 1 ? '' : 's'} to check are listed under the draft.` : '' };
}
export { money, mdy };

// Fills a brand PDF form from box values, the way the contracts team's tool does: Helvetica, at most 12pt, shrunk
// to fit the box, honouring each box's alignment. The text is drawn on the page and the boxes are removed so nothing
// stays editable; where each signer signs, dates and initials is recorded (signMap) for signing in the portal.
// Template legal wording is never touched.
import { PDFDocument, PDFName, PDFDict, PDFArray, PDFString, PDFHexString, StandardFonts, rgb } from 'pdf-lib';
import { BRAND_FORMS } from '../brandcontracts.mjs';

const MAX_FONT = 12;
const RPA = BRAND_FORMS.epic, OR = BRAND_FORMS.orange, FF = BRAND_FORMS.fantastic;
// signer boxes per template (names as in the form); Fantastic's loan prints its signature lines as text
const SIGNERS = {
  'orange_frsapa_blank.pdf': { sig: OR.sig, entitySig: OR.entitySig, dates: OR.dates },
  'epic_rpa_blank.pdf': RPA, 'montium_rpa_blank.pdf': RPA, 'epic_ct_rpa_blank.pdf': RPA, 'fantastic_rpa_blank.pdf': RPA, 'fantastic_ct_rpa_blank.pdf': RPA,
  'fantastic_loan_blank.pdf': { lines: FF.lines, lineDates: FF.lineDates },
  // California: signature and date lines are printed (page 8 the agreement, page 9 the percentage addendum)
  'orange_california_2026.pdf': { lines: [[8, 74, 562, 0], [8, 74, 488, 1], [9, 74, 374, 0], [9, 74, 297, 1]], lineDates: [[8, 100, 524, 0], [8, 100, 449, 1], [9, 100, 336, 0], [9, 100, 260, 1]] },
  // early payoff forms: the signature line sits under the printed-name box
  'epic_epo_blank.pdf': { under: 'FOR THE MERCHANT 1' }, 'fantastic_epo_blank.pdf': { under: 'FOR THE MERCHANT 1' },
};

const up1 = (d) => { const r = d.get(PDFName.of('Parent')); const o = r && d.context.lookup(r); return o instanceof PDFDict ? o : null; };
const str = (o) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o ? String(o) : '');
function fieldName(dict) {
  const parts = []; let d = dict;
  for (let i = 0; d && i < 10; i++) { const t = d.get(PDFName.of('T')); if (t) parts.unshift(str(t)); d = up1(d); }
  return parts.join('.');
}
const inherit = (dict, key) => { let d = dict; for (let i = 0; d && i < 10; i++) { const v = d.get(PDFName.of(key)); if (v) return v; d = d.has(PDFName.of('Parent')) ? d.lookup(PDFName.of('Parent'), PDFDict) : null; } return null; };

// Every widget in the form: { name, type, page (1-based), rect [x1,y1,x2,y2], q, da }.
export function widgetsOf(pdf) {
  const out = [];
  pdf.getPages().forEach((page, pi) => {
    const an = page.node.Annots(); if (!an) return;
    for (const ref of an.asArray()) {
      const w = pdf.context.lookup(ref); if (!(w instanceof PDFDict) || w.get(PDFName.of('Subtype'))?.toString() !== '/Widget') continue;
      const r = w.lookup(PDFName.of('Rect'), PDFArray).asArray().map((n) => n.asNumber());
      const ft = inherit(w, 'FT')?.toString() || '';
      out.push({ name: fieldName(w), type: ft === '/Tx' ? 'text' : ft === '/Ch' ? 'choice' : ft === '/Btn' ? 'button' : ft === '/Sig' ? 'signature' : ft, page: pi + 1,
        rect: [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])], q: Number(inherit(w, 'Q')?.toString() || 0), da: str(inherit(w, 'DA')) });
    }
  });
  return out;
}

function stripWidgets(pdf) {
  pdf.catalog.delete(PDFName.of('AcroForm'));
  for (const page of pdf.getPages()) {
    const an = page.node.Annots(); if (!an) continue;
    const keep = an.asArray().filter((r) => { const d = pdf.context.lookup(r); return !(d instanceof PDFDict) || d.get(PDFName.of('Subtype'))?.toString() !== '/Widget'; });
    if (keep.length) page.node.set(PDFName.of('Annots'), pdf.context.obj(keep)); else page.node.delete(PDFName.of('Annots'));
  }
}
const clean = (t) => String(t ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ').trim();

// values: box name -> text ("/On" or "X" ticks a checkbox). Returns { bytes, signMap, filled, missing }.
export async function fillForm(templateBytes, templateName, values, { title = '', twoSigners = true } = {}) {
  const pdf = await PDFDocument.load(templateBytes, { updateMetadata: false });
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const pages = pdf.getPages(), widgets = widgetsOf(pdf), S = SIGNERS[templateName] || {};
  const map = { sig: { 0: [], 1: [] }, date: { 0: [], 1: [] }, initials: { 0: [] } };
  const slotOf = (n) => (S.sig?.[0]?.includes(n) ? 0 : S.sig?.[1]?.includes(n) ? 1 : null);
  const filled = new Set();
  for (const w of widgets) {
    const [x1, y1, x2, y2] = w.rect, width = x2 - x1, height = y2 - y1, page = pages[w.page - 1], at = (h) => [w.page, x1 + 2, y1 + Math.max(2, (height - h) / 2), width - 4];
    const sl = slotOf(w.name);
    if (sl != null) { if (sl === 0 || twoSigners) map.sig[sl].push(at(10)); continue; }
    if (S.entitySig?.includes(w.name)) continue;   // entity guarantor signature lines: signed by owner 1 (added below when an entity is listed)
    if (S.dates?.[0]?.includes(w.name)) { map.date[0].push(at(8)); continue; }
    if (S.dates?.[1]?.includes(w.name)) { if (twoSigners) map.date[1].push(at(8)); continue; }
    if (S.initials?.[0]?.test(w.name)) { map.initials[0].push(at(8)); continue; }
    const raw = values[w.name]; if (raw == null) continue;
    let text = clean(raw);
    if (!text || /^SELECT/.test(text) || text === '/Off') continue;
    if (w.type === 'button') {   // a checkbox: an X in the box
      if (text !== '/On' && text !== 'X') continue;
      const s = Math.min(MAX_FONT, height * 0.85);
      page.drawText('X', { x: x1 + (width - font.widthOfTextAtSize('X', s)) / 2, y: y1 + (height - s) / 2 + 0.15 * s, size: s, font, color: rgb(0, 0, 0) });
      filled.add(w.name); continue;
    }
    if (w.type !== 'text' && w.type !== 'choice') continue;
    const fixed = w.da.match(/([\d.]+)\s+Tf/);
    let size = Math.min(MAX_FONT, fixed && +fixed[1] > 0 ? +fixed[1] : (height - 2) * 0.86);
    const unit = font.widthOfTextAtSize(text, 1); if (unit) size = Math.min(size, (width - 4) / unit);
    size = Math.max(size, 4);
    const tw = font.widthOfTextAtSize(text, size);
    const x = w.q === 0 ? 2 : w.q === 1 ? (width - tw) / 2 : width - tw - 2;
    page.drawText(text, { x: x1 + x, y: y1 + (height - size) / 2 + 0.15 * size, size, font, color: rgb(0, 0, 0) });
    filled.add(w.name);
  }
  if (S.under) for (const w of widgets.filter((x) => x.name === S.under)) map.sig[0].push([w.page, w.rect[0] + 2, w.rect[1] - 27, 160]);
  for (const [p, x, y, sl] of S.lines || []) if (sl === 0 || twoSigners) map.sig[sl].push([p, x, y, 200]);
  for (const [p, x, y, sl] of S.lineDates || []) if (sl === 0 || twoSigners) map.date[sl].push([p, x, y, 150]);
  // Orange: each Exhibit B entity's signature line is signed by owner 1
  if (S.entitySig) {
    const ents = ['Entity Performance Guarantor 4', 'Entity Performance Guarantor 5', 'Entity Performance Guarantor 6', 'Entity Performance Guarantor 7', 'Entity Performance Guarantor 8'];
    S.entitySig.forEach((n, i) => { if (!clean(values[ents[i]])) return; for (const w of widgets.filter((x) => x.name === n)) { const [x1, y1, x2, y2] = w.rect; map.sig[0].push([w.page, x1 + 2, y1 + Math.max(2, (y2 - y1 - 10) / 2), x2 - x1 - 4]); } });
  }
  stripWidgets(pdf);
  if (title) pdf.setTitle(title);
  const names = new Set(widgets.map((w) => w.name));
  const missing = Object.entries(values).filter(([k, v]) => clean(v) && !names.has(k)).map(([k]) => k);
  return { bytes: await pdf.save(), signMap: map, filled: [...filled], missing };
}

// The extra ACH page for accounts at a second (or third) bank: same deal, listed under the merchant's authorisation.
export async function addAchPage(bytes, { merchant, banks, brandName }) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const hv = await pdf.embedFont(StandardFonts.Helvetica), hb = await pdf.embedFont(StandardFonts.HelveticaBold);
  const p = pdf.addPage([612, 792]); let y = 720;
  const line = (t, f = hv, s = 10.5, dy = 16) => { p.drawText(clean(t), { x: 60, y, size: s, font: f }); y -= dy; };
  line('ADDITIONAL ACH ACCOUNTS', hb, 13, 26);
  line(`Merchant: ${merchant}`, hv, 10.5, 22);
  for (const t of [`In addition to the account named in the Agreement, Merchant authorizes ${brandName} to initiate the payments`, 'under the Agreement by ACH debit from the following account(s):']) line(t, hv, 10.5, 15);
  y -= 10;
  banks.forEach((b, i) => { line(`Account ${i + 2}`, hb, 10.5, 15); line(`Bank: ${b.bank || ''}`); line(`ABA routing: ${b.routing || ''}`); line(`Account number: ${b.account || ''}`, hv, 10.5, 24); });
  y -= 10;
  line('Merchant signature: ______________________________        Date: ______________', hv, 10.5, 16);
  return pdf.save();
}

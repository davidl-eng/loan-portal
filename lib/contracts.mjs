// Fills counsel's agreement templates from a deal's details, and stamps electronic signatures onto them.
// The templates' wording is never changed: values are written onto the blanks (coordinates measured from the
// templates, see POS below). Owners' SSNs go on the signature page; dates of birth and ID numbers are never written.
import { PDFDocument, PDFName, PDFDict, StandardFonts, rgb } from 'pdf-lib';
import { drawSchedule, drawFees, freqWord, r2 } from './engine.mjs';

const INK = rgb(0.05, 0.12, 0.35), BLACK = rgb(0, 0, 0), WHITE = rgb(1, 1, 1);
const DAYNAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const money = (x) => (x == null || x === '' || isNaN(x) ? '' : '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const longDate = (iso) => (iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const pct = (x) => (x ? +(x * 100).toFixed(3) + '%' : '');

export const KINDS = { loan: 'Master line of credit agreement (loan)', loan_confirmation: 'Loan confirmation (Exhibit A) for one draw', mca: 'MCA line of credit',
  orange: 'Orange: Revenue Purchase Agreement', epic: 'Epic: Revenue Purchase Agreement', montium: 'Montium: Revenue Purchase Agreement', fantastic: 'Fantastic: Business Loan and Security Agreement' };
export const BRAND_KINDS = ['orange', 'epic', 'montium', 'fantastic'];
// Whose agreement each one is: counsel's loan and MCA forms are Trueline's.
export const KIND_BRAND = { loan: 'trueline', loan_confirmation: 'trueline', mca: 'trueline', orange: 'orange', epic: 'epic', montium: 'montium', fantastic: 'fantastic' };
// The agreements a login may use, given the brand codes it can see.
export const kindsFor = (codes) => Object.keys(KINDS).filter((k) => codes.includes(KIND_BRAND[k]));
export const kindFor = (a) => (['orange', 'epic', 'montium', 'fantastic'].includes(a.brand) ? a.brand : a.mode === 'mca' || a.product === 'mca' ? 'mca' : 'loan');

// Everything the templates need, from the deal (engine shape), the chosen draw and the form's extras.
export function contractData(a, opts = {}) {
  const d = (a.draws || []).find((x) => x.id === opts.drawId) || null;
  const own = (n) => (a.owners || []).find((o) => o.name && n && o.name.toLowerCase() === n.toLowerCase()) || {};
  const signers = (opts.signers || []).filter((s) => s && s.name).slice(0, 2).map((s) => ({ ...s, cell: s.cell || own(s.name).cell || '', address: s.address || [own(s.name).address, own(s.name).city, own(s.name).state, own(s.name).zip].filter(Boolean).join(', ') }));
  const legal = a.legalName || a.name || '';
  const out = {
    kind: opts.kind || kindFor(a), date: opts.date, legal, dba: a.dba || '', ein: a.ein || '', orgState: opts.orgState || a.orgState || a.state || '',
    bizState: a.state || '', street: a.address || '', city: a.city || '', zip: a.zip || '', entityType: a.entityType || '', monthlyRevenue: a.monthlyRevenue || null, address: [a.address, [a.city, [a.state, a.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(', '),
    phone: a.phone || a.cell || '', email: a.email || '', contact: a.contact || signers[0]?.name || '',
    signers, entities: (a.crossEntities || []).map((e) => (typeof e === 'string' ? e : e.name)).filter(Boolean),
    limit: a.limit, freq: a.payFreq === 'daily' ? 'Daily' : 'Weekly', days: a.payFreq === 'daily' ? 'Monday-Friday' : DAYNAME[a.payDay] || '',
    facilityFee: a.origPct ? `${money(r2(a.limit * a.origPct))} (${pct(a.origPct)} of the Facility Amount)` : 'None',
    drawFeePct: a.drawFeePct || 0, nsf: a.nsfFee ? `${money(a.nsfFee)} per returned or rejected payment` : '', bank: opts.bank || null, terms: opts.terms || {}, loan: null,
  };
  if (d) {
    const { rows } = drawSchedule(d, { payDay: a.payDay, payFreq: a.payFreq, limit: a.limit, origPct: a.origPct, draws: [d], payments: [], instructions: [] });
    const f = drawFees(d, a), n = (a.draws || []).findIndex((x) => x.id === d.id) + 1;
    const total = r2(rows.reduce((s, r) => s + r.due, 0));
    out.loan = { number: `${a.dealId}-${n}`, n, date: d.date, amount: d.amount, fee: r2(f.fee + f.orig), net: f.net, finance: r2(total - d.amount), total,
      count: rows.length, pay: rows[0]?.due || 0, first: rows[0]?.date, last: rows[rows.length - 1]?.date, factor: d.factor || (d.amount ? r2(total / d.amount) : 0), feePct: d.feePct };
  }
  return out;
}

// ---------- drawing helpers ----------
function fitSize(font, text, maxW, size, min = 5.5) { let s = size; while (s > min && font.widthOfTextAtSize(text, s) > maxW) s -= 0.25; return s; }
function put(page, font, text, x, y, { size = 9, maxW = 240, color = BLACK } = {}) {
  text = String(text ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ').trim(); if (!text) return;
  const s = fitSize(font, text, maxW, size);
  if (font.widthOfTextAtSize(text, s) > maxW) { while (text.length > 3 && font.widthOfTextAtSize(text + '…', s) > maxW) text = text.slice(0, -1); text += '...'; }
  page.drawText(text, { x, y, size: s, font, color });
}
function wrap(font, text, size, widths) { // widths: one per line; returns lines
  const words = String(text).split(/\s+/).filter(Boolean), lines = []; let cur = '';
  for (const w of words) { const t = cur ? cur + ' ' + w : w; if (font.widthOfTextAtSize(t, size) > (widths[lines.length] ?? widths[widths.length - 1]) && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur); return lines;
}
const whiteout = (page, x, y, w, h) => page.drawRectangle({ x, y, width: w, height: h, color: WHITE });

// ---------- loan (Master Business Line of Credit and Security Agreement) ----------
function fillLoanPages(pdf, font, D, map) { // map: template page number (1-based) -> pdf page
  const P = (n) => map[n];
  const L = D.loan, T = D.terms;
  const s1 = D.signers[0] || {}, s2 = D.signers[1] || {};
  if (P(1)) { whiteout(P(1), 99, 675.5, 104, 13); put(P(1), font, longDate(D.date), 101, 678, { size: 10.5, maxW: 102 }); }
  if (P(14)) {
    const p = P(14), x = 214, w = 330;
    put(p, font, s1.name, x, 611, { maxW: w }); put(p, font, s1.title, x, 596, { maxW: w }); put(p, font, s1.email, x, 582, { maxW: w }); put(p, font, s1.ssn, x, 567.5, { maxW: w });
    put(p, font, s2.name, x, 496, { maxW: w }); put(p, font, s2.title, x, 482, { maxW: w }); put(p, font, s2.email, x, 467, { maxW: w }); put(p, font, s2.ssn, x, 452.5, { maxW: w });
    put(p, font, D.legal, 300, 302, { maxW: 250 });
    const ents = D.entities.join(', ') || 'None';
    const lines = wrap(font, ents, 8.5, [250]);
    if (lines.length <= 1) lines.forEach((t, i) => put(p, font, t, 300, 288 - i * 10, { size: 8.5, maxW: 250 }));
    else put(p, font, 'See the attached list of Entity Guarantors', 300, 288, { size: 8.5, maxW: 255 });
    put(p, font, s1.name, x, 194, { maxW: w }); put(p, font, s1.title, x, 180, { maxW: w });
  }
  if (P(15)) {
    const p = P(15), x = 300, w = 245;
    const rows = [[601, D.legal], [585, D.dba || 'None'], [569, D.orgState], [553, D.ein], [523, money(D.limit)], [492, D.freq + (D.freq === 'Weekly' && D.days ? ` (${D.days})` : '')],
      [476, T.facilityFee || D.facilityFee], [460, T.depositBaseline], [444, T.depositCount], [428, T.dscr], [412, T.daca], [396, T.riders]];
    for (const [y, v] of rows) put(p, font, v, x, y, { maxW: w });
  }
  if (P(16)) {
    const p = P(16);
    whiteout(p, 52, 689, 492, 12.5);
    const head = `Agreement dated ${longDate(D.date) || '__________'} between TRUELINE CAPITAL LLC and ${D.legal || '______________________________'} (the`;
    put(p, font, head, 54, 692, { size: 10.6, maxW: 490 });
    if (L) {
      const rows = [[637, longDate(L.date)], [623, longDate(L.date)], [609, money(L.amount)], [594, s1.name],
        [492, L.number], [478, longDate(L.date)], [464, money(L.amount)], [450, money(L.fee)], [437, T.otherFees || 'None'], [423, T.payoff || 'None'], [409, money(L.net)],
        [396, money(L.finance)], [382, money(L.total)], [368, String(L.count)], [354, money(L.pay)], [341, D.freq + (D.freq === 'Weekly' && D.days ? ` (${D.days})` : '')],
        [327, longDate(L.first)], [313, longDate(L.last)], [300, T.defaultRate], [286, T.lateFees || D.nsf], [272, T.prepay], [258, T.riders || 'None']];
      for (const [y, v] of rows) put(p, font, v, y > 580 ? 262 : 286, y, { maxW: 265 });
    }
    put(p, font, s1.name, 88, 108, { maxW: 140 }); put(p, font, s1.title, 82, 95, { maxW: 150 });
  }
  if (P(17)) {
    const p = P(17), x = 225, w = 320, B = D.bank || {};
    const rows = [[569, B.bank], [549, B.holder || D.legal], [529, B.routing], [509, B.account], [488, B.type ? B.type[0].toUpperCase() + B.type.slice(1) : ''], [468, s1.name]];
    for (const [y, v] of rows) put(p, font, v, x, y, { maxW: w });
    put(p, font, D.legal, 56, 122, { maxW: 180 }); put(p, font, s1.name, 88, 85, { maxW: 150 }); put(p, font, s1.title, 84, 72, { maxW: 150 });
  }
}

// ---------- MCA (Master Trueline Capital Purchase Agreement) ----------
function fillMcaPages(pdf, font, D) {
  const pg = pdf.getPages(), P = (n) => pg[n - 1];
  const s1 = D.signers[0] || {}, s2 = D.signers[1] || {}, L = D.loan;
  const ents = D.entities.join(', ') || 'None', inds = D.signers.map((s) => s.name).join(', ');
  const f = (n, x, y, v, maxW = 158, size = 8) => put(P(n), font, v, x, y, { size, maxW });
  f(1, 236, 593, longDate(D.date), 88);
  const maxTx = L && !D.limit ? L.amount : D.limit, factor = L?.factor || 0;
  const rows = [[512, longDate(D.date)], [496, D.legal], [475, D.dba || 'None'], [454, D.orgState], [433, D.bizState], [412, D.phone], [391, D.contact], [370, D.phone], [349, D.email],
    [328, inds], [307, ents]];
  for (const [y, v] of rows) f(1, 261, y, v);
  f(1, 266, 286, maxTx ? Number(maxTx).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '');
  f(1, 266, 265, maxTx && factor ? (r2(maxTx * factor)).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '');
  f(1, 261, 244, D.terms.purchasePct || '');
  f(1, 266, 223, L ? Number(L.pay).toLocaleString('en-US', { minimumFractionDigits: 2 }) : '');
  f(1, 261, 202, D.freq, 76); f(1, 342, 202, D.days, 76);
  for (const [n, y] of [[2, 175], [8, 174], [10, 212], [11, 270], [13, 284]]) f(n, 95, y, s1.name, 125);
  for (const [n, y] of [[2, 83], [8, 92], [10, 95], [11, 160], [13, 174]]) f(n, 95, y, s2.name, 125);
  const dfp = D.drawFeePct || L?.feePct; f(11, 108, 627, dfp ? `${pct(dfp)} of each draw` : 'None', 100);
  f(12, 272, 361, inds, 134); f(12, 263, 315, ents, 146); f(12, 263, 269, D.ein, 146);
  const B = D.bank || {};
  f(12, 245, 223, B.bank, 165); f(12, 261, 177, B.routing, 149); f(12, 263, 132, B.account, 146); f(12, 269, 102, longDate(D.date), 93);
}

async function load(bytes) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  // Drop the template's fill-in boxes (values are drawn on the page instead), so nothing stays editable.
  pdf.catalog.delete(PDFName.of('AcroForm'));
  for (const page of pdf.getPages()) {
    const annots = page.node.Annots(); if (!annots) continue;
    const keep = annots.asArray().filter((r) => { const d = pdf.context.lookup(r); return !(d instanceof PDFDict) || d.get(PDFName.of('Subtype'))?.toString() !== '/Widget'; });
    if (keep.length) page.node.set(PDFName.of('Annots'), pdf.context.obj(keep)); else page.node.delete(PDFName.of('Annots'));
  }
  return pdf;
}

// Builds the draft contract. Returns PDF bytes.
export async function buildContract(templateBytes, D) {
  if (D.kind === 'loan_confirmation') {
    const src = await load(templateBytes), pdf = await PDFDocument.create();
    const [p] = await pdf.copyPages(src, [15]); pdf.addPage(p);
    const font = await pdf.embedFont(StandardFonts.TimesRoman);
    fillLoanPages(pdf, font, D, { 16: pdf.getPages()[0] });
    pdf.setTitle(`Loan Confirmation ${D.loan?.number || ''} - ${D.legal}`);
    return pdf.save();
  }
  const pdf = await load(templateBytes), font = await pdf.embedFont(StandardFonts.TimesRoman);
  if (D.kind === 'mca') fillMcaPages(pdf, font, D);
  else { const pg = pdf.getPages(); fillLoanPages(pdf, font, D, Object.fromEntries(pg.map((p, i) => [i + 1, p]))); }
  if (D.entities.length && D.kind !== 'mca' && wrap(font, D.entities.join(', '), 8.5, [250]).length > 1 || (D.kind === 'mca' && font.widthOfTextAtSize(D.entities.join(', '), 5.5) > 158)) {
    const p = pdf.addPage([612, 792]), b = await pdf.embedFont(StandardFonts.TimesRomanBold);
    p.drawText('ENTITY GUARANTORS (CROSS-COLLATERALIZATION) - ATTACHED LIST', { x: 54, y: 730, size: 11, font: b });
    p.drawText(`Borrower / Merchant: ${D.legal}`, { x: 54, y: 710, size: 10, font });
    D.entities.forEach((e, i) => p.drawText(`${i + 1}. ${e}`, { x: 64, y: 685 - i * 16, size: 10, font }));
  }
  pdf.setTitle(`${KINDS[D.kind]} - ${D.legal}`);
  return pdf.save();
}

// Where each signer's signature and date go: template page (1-based, of the generated file), x, y.
const SIGN = {
  loan: [
    { sig: [[14, 214, 553], [14, 214, 209], [16, 78, 121, 1], [17, 104, 96, 1]], date: [[14, 214, 538], [14, 214, 165], [16, 82, 82], [17, 84, 59]] },
    { sig: [[14, 214, 438]], date: [[14, 214, 424]] }],
  loan_confirmation: [{ sig: [[1, 78, 121, 1]], date: [[1, 82, 82]] }, { sig: [], date: [] }],
  mca: [
    { sig: [[2, 92, 198, 1], [8, 92, 188, 1], [11, 92, 208, 1], [12, 298, 409, 1, 1], [13, 92, 222, 1]], date: [[12, 269, 102]] },
    { sig: [[2, 92, 120, 1], [8, 92, 106, 1], [11, 92, 90, 1], [13, 92, 104, 1]], date: [] }],
};

// Each signer's spots (page, x, y) for e-signing elsewhere: the brand form's recorded map, or the Trueline layout.
export function signSpots(kind, signMap) {
  const n = Math.max(signMap?.sig?.length || 0, SIGN[kind]?.length || 0, 2);
  return Array.from({ length: n }, (_, i) => signMap
    ? { sig: (signMap.sig?.[i] || []).map(([p, x, y]) => [p, x, y]), date: (signMap.date?.[i] || []).map(([p, x, y]) => [p, x, y]), initials: (signMap.initials?.[i] || []).map(([p, x, y]) => [p, x, y]) }
    : { sig: (SIGN[kind]?.[i]?.sig || []).map(([p, x, y]) => [p, x, y]), date: (SIGN[kind]?.[i]?.date || []).map(([p, x, y]) => [p, x, y]), initials: [] });
}

// Stamps the signatures given so far onto the draft and appends the signing record. Returns PDF bytes.
export async function stampSignatures(draftBytes, kind, sigs, meta) {
  const pdf = await PDFDocument.load(draftBytes, { updateMetadata: false });
  const pg = pdf.getPages(), it = await pdf.embedFont(StandardFonts.HelveticaOblique), hv = await pdf.embedFont(StandardFonts.Helvetica), hb = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const s of sigs) {
    const M = meta.signMap;
    if (M) { // brand forms: positions recorded when the contract was generated
      const day = new Date(s.at).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
      const ini = s.typed.split(/\s+/).map((w) => w[0]).join('').toUpperCase().slice(0, 4);
      for (const [n, x, y, w] of M.sig?.[s.slot] || []) { const p = pg[n - 1]; if (p) put(p, it, s.typed, x, y, { size: 11, maxW: Math.max(60, w), color: INK }); }
      for (const [n, x, y, w] of M.date?.[s.slot] || []) { const p = pg[n - 1]; if (p) put(p, hv, day, x, y, { size: 8.5, maxW: Math.max(50, w), color: INK }); }
      for (const [n, x, y, w] of M.initials?.[s.slot] || []) { const p = pg[n - 1]; if (p) put(p, it, ini, x, y, { size: 9, maxW: Math.max(20, w), color: INK }); }
      continue;
    }
    const at = SIGN[kind]?.[s.slot]; if (!at) continue;
    const day = new Date(s.at).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
    for (const [n, x, y, note, withTitle] of at.sig) {
      const p = pg[n - 1]; if (!p) continue;
      put(p, it, s.typed + (withTitle && s.title ? ' / ' + s.title : ''), x, note ? y + 2 : y - 1, { size: note ? 12 : 10.5, maxW: withTitle ? 190 : 135, color: INK });
      if (note) put(p, hv, `Signed electronically ${day}`, x, y - 6, { size: 5.5, maxW: 135, color: INK });
    }
    for (const [n, x, y] of at.date) { const p = pg[n - 1]; if (p) { if (kind === 'mca') whiteout(p, x - 1, y - 2, 92, 11); put(p, hv, day, x, y, { size: 8.5, maxW: 90, color: INK }); } }
  }
  const c = pdf.addPage([612, 792]); let y = 740;
  const line = (t, f = hv, size = 9.5, dy = 14) => { put(c, f, t, 54, y, { size, maxW: 504 }); y -= dy; };
  line('ELECTRONIC SIGNATURE RECORD', hb, 13, 22);
  line(`Document: ${meta.title}`); line(`Deal: ${meta.dealId}   Contract ID: ${meta.id}`);
  line(`SHA-256 of the document as sent for signature: ${meta.sha256}`, hv, 8, 14);
  line(`Sent for signature: ${meta.sentAt ? new Date(meta.sentAt).toLocaleString('en-US', { timeZone: 'America/New_York' }) + ' ET' : ''}`, hv, 9.5, 22);
  for (const s of sigs) {
    line(`Signer ${s.slot + 1}: ${s.name}${s.title ? ', ' + s.title : ''}`, hb, 10.5, 15);
    line(`Typed signature adopted: ${s.typed}`); line(`Portal login: ${s.email || ''}`);
    line(`Signed: ${new Date(s.at).toLocaleString('en-US', { timeZone: 'America/New_York' })} ET`);
    line(`IP address: ${s.ip || 'unknown'}`); line(`Browser: ${String(s.ua || '').slice(0, 110)}`, hv, 8, 20);
  }
  y -= 6;
  for (const t of wrap(hv, 'Each signer above signed in the Trueline Capital portal after signing in with their own login, reviewing the document, ticking a box consenting to do business electronically and to be bound by the document, and typing their name as their signature. Under the federal ESIGN Act and the Uniform Electronic Transactions Act, that electronic signature has the same effect as a handwritten one.', 9, [504]))
    line(t, hv, 9, 12);
  pdf.setTitle(`${meta.title} (signed)`);
  return pdf.save();
}

export async function sha256hex(bytes) {
  const h = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

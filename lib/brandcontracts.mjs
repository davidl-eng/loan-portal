// Contracts for the other brands (Orange, Epic, Montium, Fantastic): each brand's own form, with its fill-in boxes
// mapped by name and position (lib/templates/<brand>.json, measured from the forms). Values are drawn on the page; the
// boxes themselves are removed so nothing stays editable. SSNs, bank portal logins and passwords are never filled.
import { PDFDocument, PDFName, PDFDict, StandardFonts, rgb } from 'pdf-lib';
import epicW from './templates/epic.json' with { type: 'json' };
import montiumW from './templates/montium.json' with { type: 'json' };
import orangeW from './templates/orange.json' with { type: 'json' };
import fantasticW from './templates/fantastic.json' with { type: 'json' };

const num = (x) => (x == null || x === '' || isNaN(x) ? '' : Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const shortDate = (iso) => (iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC' }) : '');
const pctNum = (x) => (x == null || x === '' ? '' : String(x).replace(/%/g, '').trim());
const NEVER = /SSN|^SS$|Home Address 2|password|username|security question|answer|bank portal|any other information|^8 \d$|^[12]$|undefined_[34]$|Description of Claim|Parties|Case Number|Debtor|Secured Party|Description of Lien/i;

// Shared values for the brand forms.
function V(D) {
  const L = D.loan || {}, s1 = D.signers[0] || {}, s2 = D.signers[1] || {};
  const daily = D.freq === 'Daily';
  return { L, s1, s2, daily, date: shortDate(D.date), legal: D.legal, dba: D.dba, street: D.street || '', city: D.city || '', state: D.bizState, zip: D.zip || '',
    cityState: [D.city, D.bizState].filter(Boolean).join(', '), phone: D.phone, email: D.email, ein: D.ein, orgState: D.orgState, entityType: (D.entityType || '').toUpperCase(),
    price: num(L.amount), rtr: num(L.total), pay: num(L.pay), spec: pctNum(D.terms.purchasePct), fee: num(L.fee), net: num(L.net), count: L.count ? String(L.count) : '',
    interest: num(L.finance), maturity: shortDate(L.last), freqWord: daily ? 'DAILY' : 'WEEKLY', days: daily ? 'Monday-Friday' : D.days, payoff: num(D.terms.payoff || 0),
    deposits: D.monthlyRevenue ? num(D.monthlyRevenue) : '', bank: D.bank || {}, ents: D.entities };
}

const RPA = { // Epic and Montium Revenue Purchase Agreement
  title: 'Revenue Purchase Agreement',
  value(w, v) {
    const n = w.n;
    if (n === 'State' && w.p === 1 && w.r[1] > 575) return v.orgState;
    const m = { DATE: v.date, 'Merchants Legal Name': v.legal, DBA: v.dba, 'Physical Address': v.street, City: v.city, State: v.state, Zip: v.zip, 'Business Phone': v.phone,
      'FOR THE MERCHANT 1': v.s1.name, 'FOR THE MERCHANT 2': v.s2.name, 'Cellphone Number': v.s1.cell || v.phone, 'Email Address': v.s1.email || v.email, 'Purchase Price': v.price,
      'Purchased Percent': v.spec, 'Purchased Amount': v.rtr, 'Payment Frequency': v.daily ? 'Daily (Monday-Friday)' : `Weekly (${v.days})`, Daily: v.pay, Entity: v.entityType,
      'Merchants Legal Name + Other': v.legal, Other: v.ents.join(', '), 'Tax ID': v.ein, 'A Underwriting Fee': v.fee, 'B Origination Fee': '', 'Bank Name': v.bank.bank,
      'ABA Routing': v.bank.routing, 'DDA Account': v.bank.account, Title: v.s1.title };
    return m[n];
  },
  sig: { 0: ['Signature', 'Signature_3', 'Signature_5', 'Signature_7', 'undefined', 'X', 'Merchant  Owner Signature'], 1: ['Signature_2', 'Signature_4', 'Signature_6', 'Signature_8', 'undefined_2'] },
  initials: { 0: /^Initial(_\d+)?$/ },
};

const ORANGE = {
  title: 'Future Receipts Sale and Purchase Agreement',
  value(w, v) {
    const n = w.n;
    if (/FRSAPA dated|between Buyer and Seller dated/.test(n)) return v.date;
    const ent = n.match(/^Entity Performance Guarantor s? ?(\d)$/); if (ent) { const i = +ent[1] - (+ent[1] >= 4 ? 4 : 1); return v.ents[i] || ''; }
    if (/^Notice address for Entity Performance Guarantor/.test(n)) { const k = n.match(/_(\d)$/); const i = k ? +k[1] - 1 : 0; return v.ents[i] ? [v.street, v.cityState, v.zip].filter(Boolean).join(', ') : ''; }
    if (n === 'CONTACT NOTICE EMAIL') { const i = Math.round((726 - w.r[3]) / 128); return v.ents[i] ? v.email : ''; }
    if (n === 'As well as all entities listed on Exhibit B') return v.ents.length > 3 ? 'As well as all entities listed on Exhibit B' : '';
    const t = n.match(/^Title(?:_(\d+))?$/); if (t) { const k = t[1] ? +t[1] : 1; if (k >= 13) { const i = k - 13; return v.ents[i] ? v.s1.title : ''; } return k % 2 ? v.s1.title : v.s2.title; }
    if (n === 'Contact Name' && w.p === 16) { const i = Math.round((663 - w.r[3]) / 128); return v.ents[i] ? v.s1.name : ''; }
    const m = { 'Contact Name': v.s1.name, 'Contact Name_2': v.s2.name, 'Home Address': v.s1.address, 'Home Address 1': v.s2.address, 'Cellphone Number': v.s1.cell, 'Cellphone Number_2': v.s2.cell,
      'Contact Notice Email': v.s1.email, 'Contact Notice Email_2': v.s2.email, 'PURCHASED PRICE': v.price, FEES: v.fee, RENEWAL: v.payoff, 'NET AMOUNT': v.net, 'PAYBACK AMOUNT': v.rtr,
      'SPECIFIED PERCENTAGE': v.spec, 'DAILY OR WEEKLY AMOUNT': v.pay, 'COMPANY NAME': v.legal, DBA: v.dba, 'BUSINESS ADDRESS': v.street, 'STATE OF INCORPORATION': v.orgState, EIN: v.ein,
      'BUSINESS CITY': v.city, 'BUSINESS STATE': v.state, 'BUSINESS ZIP': v.zip, 'MERCHANTS EMAIL': v.email, 'MERCHANTS PHONE NUMBER': v.phone, 'payment frequency': v.days, Dropdown12: v.freqWord,
      'Bank Name': v.bank.bank, 'BANK ROUTING': v.bank.routing, 'BANK ACCOUNT': v.bank.account, 'This is the set percentage of future receipts sold to Orange by Merchant': v.spec ? v.spec + '%' : '',
      "MERCHANT'S MONTHLY DEPOSITS": v.deposits };
    return m[n];
  },
  sig: { 0: ['Sign here', 'Sign Here', 'Sign here_3', 'Sign here_5', 'Sign here_7', 'Sign here_9'], 1: ['Sign here_2', 'Sign Here_2', 'Sign here_6', 'Sign here_8', 'Sign here_10'] },
  entitySig: ['Sign here_11', 'Sign here_12', 'Sign here_13', 'Sign here_14', 'Sign here_15'],
  dates: { 0: ['Date'], 1: ['Date_2'] },
};

const FANTASTIC = {
  title: 'Business Loan and Security Agreement',
  value(w, v) {
    const n = w.n, y = w.r[1];
    if (n === 'Title') { if (w.p === 19 && y < 100) return ''; if (w.p === 19 && y > 220 && y < 260) return v.s2.title; return v.s1.title; }
    if (n === 'FF' || n === 'Date' || n === 'Text1') return '';
    const ag = n.match(/^Additional Guarantors (\d)$/); if (ag) return v.ents[+ag[1] - 1] || '';
    const m = { 'Borrower - Entity': v.legal, 'Street Address': v.street, 'City State': v.cityState, 'Zip Code': v.zip, 'Cell Phone': v.phone, 'Email Address': v.email,
      'Guarantor 1': v.s1.name, 'Guarantor 2': v.s2.name, 'Street Address_2': v.s1.address, 'Street Address_3': v.s2.address,
      undefined: v.price, undefined_2: v.L.origFee != null ? num(v.L.origFee) : '', undefined_3: v.L.uwFee != null ? num(v.L.uwFee) : v.fee, undefined_4: v.payoff, undefined_5: v.net, undefined_6: v.maturity,
      undefined_7: v.daily ? 'X' : '', 'daily or': v.daily ? '' : 'X', '1 Each Business Day immediately following the date of disbursement of the': v.count, 'payments of': v.pay,
      undefined_8: v.interest, undefined_9: v.rtr, 'Bank Name': v.bank.bank, 'Legal Title of Account': v.bank.holder || v.legal, 'Bank ABA': v.bank.routing, 'Account Number': v.bank.account,
      'Type of Account': v.bank.type ? v.bank.type[0].toUpperCase() + v.bank.type.slice(1) : '', 'Tax ID EIN of Borrower': v.ein };
    return m[n];
  },
  // signature lines are printed text on these pages: [page, x, y, slot]; the Date box beside each gets the signing date
  lines: [[18, 32, 360, 0], [19, 32, 603, 0], [19, 32, 429, 0], [19, 32, 278, 1], [20, 32, 524, 0]],
  lineDates: [[18, 288, 360, 0], [19, 288, 603, 0], [19, 288, 429, 0], [19, 288, 278, 1], [20, 288, 524, 0]],
};

export const BRAND_FORMS = {
  epic: { ...RPA, widgets: epicW, file: 'templates/epic.pdf' },
  montium: { ...RPA, widgets: montiumW, file: 'templates/montium.pdf' },
  orange: { ...ORANGE, widgets: orangeW, file: 'templates/orange.pdf' },
  fantastic: { ...FANTASTIC, widgets: fantasticW, file: 'templates/fantastic.pdf' },
};

function put(page, font, text, x, y, size, maxW) {
  text = String(text ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ').trim(); if (!text) return;
  let s = size; while (s > 5 && font.widthOfTextAtSize(text, s) > maxW) s -= 0.25;
  while (text.length > 3 && font.widthOfTextAtSize(text, s) > maxW) text = text.slice(0, -1);
  page.drawText(text, { x, y, size: s, font, color: rgb(0, 0, 0) });
}

// Fills a brand form; returns { bytes, signMap } where signMap holds where each signer signs, dates and initials.
export async function buildBrandContract(templateBytes, brand, D) {
  const F = BRAND_FORMS[brand]; if (!F) throw new Error('No contract form for this brand yet');
  const pdf = await PDFDocument.load(templateBytes, { updateMetadata: false });
  pdf.catalog.delete(PDFName.of('AcroForm'));
  for (const page of pdf.getPages()) { const an = page.node.Annots(); if (!an) continue;
    const keep = an.asArray().filter((r) => { const d = pdf.context.lookup(r); return !(d instanceof PDFDict) || d.get(PDFName.of('Subtype'))?.toString() !== '/Widget'; });
    if (keep.length) page.node.set(PDFName.of('Annots'), pdf.context.obj(keep)); else page.node.delete(PDFName.of('Annots')); }
  const font = await pdf.embedFont(StandardFonts.TimesRoman), pages = pdf.getPages(), v = V(D);
  const map = { sig: { 0: [], 1: [] }, date: { 0: [], 1: [] }, initials: { 0: [] } };
  const slotOf = (n) => (F.sig?.[0]?.includes(n) ? 0 : F.sig?.[1]?.includes(n) ? 1 : null);
  for (const w of F.widgets) {
    const [x1, y1, x2, y2] = w.r, h = y2 - y1, page = pages[w.p - 1]; if (!page) continue;
    const sl = slotOf(w.n);
    if (sl != null) { if (sl === 0 || D.signers[1]) map.sig[sl].push([w.p, x1 + 2, y1 + Math.max(2, (h - 10) / 2), x2 - x1 - 4]); continue; }
    if (F.entitySig?.includes(w.n)) { const i = F.entitySig.indexOf(w.n); if (v.ents[i]) map.sig[0].push([w.p, x1 + 2, y1 + Math.max(2, (h - 10) / 2), x2 - x1 - 4]); continue; }
    if (F.dates?.[0]?.includes(w.n)) { map.date[0].push([w.p, x1 + 2, y1 + Math.max(2, (h - 8) / 2), x2 - x1 - 4]); continue; }
    if (F.dates?.[1]?.includes(w.n)) { if (D.signers[1]) map.date[1].push([w.p, x1 + 2, y1 + Math.max(2, (h - 8) / 2), x2 - x1 - 4]); continue; }
    if (F.initials?.[0]?.test(w.n)) { map.initials[0].push([w.p, x1 + 2, y1 + Math.max(2, (h - 8) / 2), x2 - x1 - 4]); continue; }
    if (w.t === 'Sig' || NEVER.test(w.n)) continue;
    const val = F.value(w, v); if (val == null || val === '') continue;
    const size = Math.min(9, Math.max(6, h - 5));
    if (w.t === 'Btn') { put(page, font, val, x1 + 1, y1 + 0.5, 7, x2 - x1); continue; }
    put(page, font, val, x1 + 2, y1 + Math.max(2, (h - size) / 2 + 1), size, x2 - x1 - 4);
  }
  for (const [p, x, y, sl] of F.lines || []) if (sl === 0 || D.signers[1]) map.sig[sl].push([p, x, y, 200]);
  for (const [p, x, y, sl] of F.lineDates || []) if (sl === 0 || D.signers[1]) map.date[sl].push([p, x, y, 150]);
  pdf.setTitle(`${F.title} - ${D.legal}`);
  return { bytes: await pdf.save(), signMap: map, title: F.title };
}

// Reads the bank's two morning text reports (ACH Remittance Advice Detail and ACH Return Item Report)
// and turns them into the bounce email table and the servicing-system debit import. Account numbers are
// reduced to the last 4 digits as soon as they are read; nothing else keeps them.

export const RTEXT = { R01: 'Insufficient Funds', R02: 'Account Closed', R03: 'No Acct/Cannot Locate', R04: 'Invalid Account Number', R05: 'Unauthorized Debit Entry',
  R06: 'Returned Per Odfi’S Request', R07: 'Authorization Revoked By Customer', R08: 'Payment Stopped', R09: 'Uncollected Funds', R10: 'Customer Advises Not Authorized',
  R11: 'Entry Not In Terms Of Auth', R16: 'Acct Frzn/Ret Per Ofac', R20: 'Non-Transaction Account', R29: 'Corp Cust Advises Not Auth', R31: 'Permissible Return Entry' };
// Entry description -> short funder label used in the import ("ACH-BU Orange")
export const FUNDER_SHORT = { ORNGPMT: 'Orange', FNDVPMT: 'Fundova', SWFTPMT: 'Swift', EPICPMT: 'Epic', CPASPMT: 'CapAsst', CAMBPMT: 'CambAdv', FANTPMT: 'FantFnd', MONTPMT: 'MontAdv', ORNGEOW: 'Orange', TRLNPMT: 'Trueline' };
export const DEBIT_TYPE = { D: 'Daily', M: 'Wkly Mon', T: 'Wkly Tue', W: 'Wkly Wed', H: 'Wkly Thu', F: 'Wkly Fri', N: 'Next Day', S: 'Same Day', I: 'Irregular', R: 'Refund' };
// Company name -> short label, for entries whose description is not a funder code (e.g. a number)
export const COMPANY_SHORT = [[/^orange/i, 'Orange'], [/^epic/i, 'Epic'], [/^fundova/i, 'Fundova'], [/^capital assist/i, 'CapAsst'], [/^fantas/i, 'FantFnd'], [/^montium/i, 'MontAdv'], [/^swift/i, 'Swift'], [/^camb/i, 'CambAdv'], [/^trueline/i, 'Trueline']];
export const shortOf = (desc, company) => { const d = String(desc || '').toUpperCase().replace(/SD$/, ''); if (FUNDER_SHORT[d]) return FUNDER_SHORT[d];
  const c = COMPANY_SHORT.find(([re]) => re.test(String(company || ''))); return c ? c[1] : String(desc || '').replace(/Pmt$/i, ''); };

const MONTHS = { January: 1, February: 2, March: 3, April: 4, May: 5, June: 6, July: 7, August: 8, September: 9, October: 10, November: 11, December: 12 };
const isoOf = (s) => { let m = String(s || '').match(/([A-Z][a-z]+) (\d{1,2}), (\d{4})/); if (m && MONTHS[m[1]]) return `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = String(s || '').match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}` : null; };
const amt = (s) => Math.round(Number(String(s || '').replace(/[$,\s]/g, '')) * 100) / 100;
const last4 = (s) => { const d = String(s || '').replace(/\D/g, ''); return d ? d.slice(-4) : ''; };

// Every "Label: value" pair on a line (the remittance report has two columns per line).
function pairs(block) {
  const o = {};
  for (const line of block.split(/\r?\n/)) for (const m of line.matchAll(/([A-Z][A-Za-z#/. ]*?):\s*(\S(?:.*?\S)?)?(?=\s{2,}[A-Z][A-Za-z#/. ]*?:|\s*$)/g)) { const k = m[1].trim(); if (!(k in o)) o[k] = (m[2] || '').trim(); }
  return o;
}
const reportDate = (text) => { const m = String(text).match(/(\d{1,2}\/\d{1,2}\/\d{4})\s+\d{1,2}:\d{2}\s*[AP]M/); return m ? isoOf(m[1]) : null; };

export function parseRemittance(text) {
  const date = reportDate(text);
  const items = String(text).split(/RECEIVER INFORMATION/).slice(1).map((b) => {
    const p = pairs(b);
    return { receiverName: p['Receiver Name'], id: p['ID Number'], acct: last4(p['DFI Account Number']), effective: isoOf(p['Effective Entry Date']), settlement: isoOf(p['Settlement Date']),
      amount: amt(p['Amount']), txnCode: p['Transaction Type'], desc: p['Entry Description'], originator: p['Originator Name'], trace: p['ACH Trace Number'] };
  }).filter((x) => x.id && x.amount > 0);
  return { date, items };
}

export function parseReturns(text) {
  const date = reportDate(text);
  const items = String(text).split(/ORIGINATOR OF ORIGINAL ENTRY/).slice(1).map((b) => {
    const p = pairs(b);
    return { company: p['Company Name'], desc: p['Company Entry Description'], id: p['Individual ID Number'], receiverName: p['Receiving Company Name'], acct: last4(p['Receiver Account Number']),
      amount: amt(p['Amount']), effective: isoOf(p['Effective Entry Date']), code: (p['Return Reason Code'] || '').slice(0, 3), codeText: p['Return Reason Code Description'],
      settlement: isoOf(p['Return Settlement Date']), returnTrace: p['ACH Return Trace Number'], origTrace: p['ACH Original Trace Number'], txnCode: p['Transaction Code'] };
  }).filter((x) => x.id && x.code);
  return { date, items };
}

// "2632-NER8-D" -> { code: '2632-NER8', merchant: '2632', collector: 'ACH8', type: 'Daily' }
export function splitId(id) {
  const s = String(id || '').trim(); const m = s.match(/^(\d+)-([A-Za-z]*)(\d*)(?:-([A-Z]))?$/);
  if (!m) return { code: s, merchant: s.split('-')[0], collector: 'ACH1', type: '' };
  return { code: `${m[1]}-${m[2]}${m[3]}`, merchant: m[1], collector: 'ACH' + (m[3] || '1'), type: DEBIT_TYPE[m[4]] || m[4] || '' };
}
const mdy = (iso, yy) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${yy ? iso.slice(2, 4) : iso.slice(0, 4)}` : '');

// names: { 'CODE': { name, funder } } from the "Deals Names & Codes" tab (Bank Code, Deal Name, ..., Funder)
export function namesFromSheet(aoa) {
  const h = (aoa[0] || []).map((v) => String(v ?? '').toLowerCase()); const ci = h.findIndex((v) => /bank code/.test(v)), ni = h.findIndex((v) => /deal name/.test(v)), fi = h.findIndex((v) => /^funder/.test(v));
  if (ci < 0 || ni < 0) return null;
  const o = {}; for (const r of aoa.slice(1)) { const c = String(r[ci] ?? '').trim(); if (c && r[ni]) o[c.toUpperCase()] = { name: String(r[ni]).trim(), funder: fi >= 0 ? String(r[fi] ?? '').trim() : '' }; }
  return o;
}

// Import rows for the servicing system: bounces (negative) first, then payments.
// opts.paymentDates: which effective dates' payments to include (default: the remittance report date)
// The bank's receiver name is the deal the money is for; when it names a different deal than the ID number
// (an ID typed on the wrong row), the receiver name wins and the row is flagged.
export const dealIdOf = (x) => { const rn = String(x.receiverName || '').trim(); const id = String(x.id || '').trim();
  return /^\d+-[A-Za-z]+\d*$/.test(rn) && !id.toUpperCase().startsWith(rn.toUpperCase()) ? { id: rn, flag: `ID number ${id} is on this entry, but the receiver name is ${rn}: posted to ${rn}` } : { id, flag: '' }; };

export function buildImport(remit, rets, names = {}, opts = {}) {
  const nm = (id, fallback) => names[splitId(id).code.toUpperCase()]?.name || fallback || splitId(id).code;
  const retDate = rets?.date || remit?.date;
  const bounces = (rets?.items || []).map((r) => { const { id, flag } = dealIdOf(r); const s = splitId(id);
    return { kind: 'bounce', collector: s.collector, date: retDate, merchant: s.merchant, name: nm(id, r.receiverName), amount: -r.amount, id: r.id, flag, code: r.code, codeText: r.codeText, effective: r.effective,
      description: `${r.code}-${RTEXT[r.code] || r.codeText || ''}-BU ${shortOf(r.desc, r.company)} (Pmt Date: ${mdy(r.effective, true)})`, funder: names[s.code.toUpperCase()]?.funder || '', company: r.company, acct: r.acct, debitType: s.type }; });
  const dates = opts.paymentDates || [remit?.date];
  const pays = (remit?.items || []).filter((p) => dates.includes(p.effective)).map((p) => { const { id, flag } = dealIdOf(p); const s = splitId(id);
    return { kind: 'payment', collector: s.collector, date: p.effective, merchant: s.merchant, name: nm(id, p.receiverName), amount: p.amount, id: p.id, flag, effective: p.effective, company: p.originator,
      description: `ACH-BU ${shortOf(p.desc, p.originator)}`, funder: names[s.code.toUpperCase()]?.funder || '', acct: p.acct, debitType: s.type }; });
  return [...bounces, ...pays];
}
export const importCsv = (rows) => ['collector,Date,merchant_number,merchant_name,amount,description,type',
  ...rows.map((r) => [r.collector, mdy(r.date), r.merchant, r.name, (r.amount < 0 ? '-' : '') + '$' + Math.abs(r.amount).toLocaleString('en-US', { minimumFractionDigits: 2 }), r.description, 'Upload']
    .map((v) => (/[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(','))].join('\n') + '\n';

// Debits stay "in return window" for two banking days after the effective date; with no return by then they are presumed cleared.
export function bizAdd(iso, n) { let d = new Date(iso + 'T12:00:00Z'); while (n > 0) { d = new Date(d.getTime() + 864e5); if (![0, 6].includes(d.getUTCDay())) n--; } return d.toISOString().slice(0, 10); }

// Rows for the bounce email the underwriters get (BU Bounce Email layout). Notes are typed by staff.
export const bounceEmailRows = (rows) => rows.filter((r) => r.kind === 'bounce').map((r) => ({ returnDate: r.date, id: r.id, name: r.name, funder: r.funder, amount: -r.amount,
  effective: r.effective, code: `${r.code}-${String(r.codeText || RTEXT[r.code] || '').toUpperCase()}`, account: r.acct ? '*** ' + r.acct : '', company: r.company, debitType: r.debitType, flag: r.flag, notes: '' }));

// Manual lines pasted in the Debit Import's own layout (same-day debits, placeholders): collector,Date,merchant_number,merchant_name,amount,description[,type]
export function parseManual(text) {
  const out = [], bad = [];
  for (const [i, line] of String(text || '').split(/\r?\n/).entries()) {
    if (!line.trim() || /^collector,/i.test(line)) continue;
    const c = []; let cur = '', q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if ((ch === ',' || ch === '\t') && !q) { c.push(cur); cur = ''; } else cur += ch; }
    c.push(cur);
    const d = String(c[1] || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/), a = Number(String(c[4] || '').replace(/[$,\s]/g, ''));
    if (c.length < 6 || !d || !Number.isFinite(a) || !a) { bad.push(i + 1); continue; }
    const y = d[3].length === 2 ? '20' + d[3] : d[3];
    out.push({ kind: 'manual', collector: c[0].trim(), date: `${y}-${d[1].padStart(2, '0')}-${d[2].padStart(2, '0')}`, merchant: c[2].trim(), name: c[3].trim(), amount: Math.round(a * 100) / 100, description: c[5].trim() });
  }
  return { rows: out, bad };
}

// The bounce email table, laid out like the one sent to the underwriters: blue header, return code cell red for R01 and
// green for R08 (amber for anything else), rows with a note in bold, sorted by funder then deal name. rows need .note.
const BT_H = ['Return Date:', 'Deal Name:', 'Funder:', 'Amount:', 'Effec Entry Date:', 'Return Code:', 'Account:', 'Company:', 'Debit Type:', 'Notes'];
const btEsc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const btUs = (iso) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '');
const btMoney = (n) => '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const codeColor = (code) => { const c = String(code || '').slice(0, 3).toUpperCase(); return c === 'R01' ? '#e8412c' : c === 'R08' ? '#3fae49' : '#f2b233'; };
export function sortBounces(rows) {
  return [...rows].sort((a, b) => String(a.funder || '').localeCompare(String(b.funder || '')) || String(a.name || '').localeCompare(String(b.name || '')));
}
export function bounceTable(rows) {
  const list = sortBounces(rows);
  const cell = 'border:1px solid #9aa5b1;padding:2px 6px;font:13px Arial,sans-serif;white-space:nowrap';
  const head = `<tr>${BT_H.map((h) => `<th style="${cell};background:#4a90e2;color:#000;text-align:left">${btEsc(h)}</th>`).join('')}</tr>`;
  const body = list.map((r) => {
    const b = r.note ? ';font-weight:bold' : '';
    const v = [btUs(r.returnDate), r.name, r.funder, btMoney(r.amount), btUs(r.effective), r.code, r.account, r.company, r.debitType, r.note || ''];
    return `<tr>${v.map((x, j) => `<td style="${cell}${b}${j === 3 || j === 0 || j === 4 ? ';text-align:right' : ''}${j === 5 ? `;background:${codeColor(r.code)};font-size:11px` : ''}">${btEsc(x)}</td>`).join('')}</tr>`;
  }).join('');
  const html = `<table style="border-collapse:collapse">${head}${body}</table>`;
  const text = [BT_H, ...list.map((r) => [btUs(r.returnDate), r.name, r.funder, btMoney(r.amount), btUs(r.effective), r.code, r.account, r.company, r.debitType, r.note || ''])].map((x) => x.join('\t')).join('\n');
  return { html, text, rows: list };
}

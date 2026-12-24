// State disclosures: the brand's disclosure calculator (xlsx) and the state's Word form (docx), filled the way the
// contracts team's tool does. The Word forms are mail-merge templates; only merge fields are filled, never the wording.
// Funder name, address, phone and email come from the portal's brand record (some calculators still show Epic's).
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import CONSTS from './calc-constants.json' with { type: 'json' };
import { nextBusinessDay } from './core.mjs';

const key = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
const round2 = (x) => { const n = Number(Number(x).toPrecision(15)); return (Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-9)) / 100; };
const strip0 = (s) => (s.startsWith('0.') ? s.slice(1) : s);
export const textMoney = (x) => (x < 0 ? '' : '$' + strip0(round2(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + ' ');
export const textPct = (x) => (x < 0 ? '' : strip0(round2(x * 100).toFixed(2)) + '% ');
const textInt = (x) => (Math.round(x) ? String(Math.round(x)) : '');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Funder details: the brand record's, else the calculator's own for Orange and Epic (Fantastic's and Montium's show Epic's).
export function funderOf(brand, rec, notes = []) {
  const q = CONSTS[brand] || {};
  const own = brand === 'orange' || brand === 'epic';
  const pick = (v, cell, label) => { if (v) return v; if (own) return q[cell] || ''; notes.push(`${label} for ${brand[0].toUpperCase() + brand.slice(1)} isn't set in the portal's brand settings, so the disclosure leaves it blank (the calculator's copy is Epic's) - add it under Settings.`); return ''; };
  return { name: pick(rec?.legal_name || rec?.name, 'Q7', 'Funder name'), address: pick(rec?.letter_address, 'Q8', 'Funder address'), phone: pick(rec?.support_phone, 'Q9', 'Funder phone'), email: pick(rec?.support_email, 'Q10', 'Funder email') };
}

// The merge values for the Word form (the calculator's "row 2").
export function disclosureValues(deal, f, aprPct, brand, funder) {
  const q = CONSTS[brand] || {};
  const daily = deal.daily, weeks = daily ? deal.n / 5 : deal.n;
  const { price, payback, fees: fee, prior } = deal;
  const amountFinanced = price - fee, recipient = amountFinanced - prior, monthlyCost = payback / (weeks / 4.3);
  const avg = deal.avgRevenue || 0, d = deal.today;
  const fu = funder || { name: q.Q7, address: q.Q8, phone: q.Q9, email: q.Q10 };
  const v = {
    Revenue_Purchased: textMoney(payback), Purchase_Price: textMoney(price), Amount_ReFi: textMoney(prior), Third_Party_Payment: textMoney(0), Origination_Fee: textMoney(fee),
    Broker_Fee_Merchant: textMoney(0), Broker_Fee_Funder: textMoney(deal.brokerComp || 0), Monthly_Revenue: textMoney(avg), Amount_Financed: textMoney(amountFinanced), Recipient_Funds: textMoney(recipient),
    APR: textPct(aprPct / 100), Finance_Charge: textMoney(payback + fee - price), Total_Payment: textMoney(payback), Monthly_Cost: textMoney(monthlyCost),
    Estimated_Payment: textMoney(payback / (daily ? weeks * 5 : weeks)), Payment_Terms: avg ? textPct(monthlyCost / avg) : '', Estimated_Term: textInt(weeks * 7),
    Payment_Days: textInt(daily ? weeks * 5 : weeks * 7), Payment_Frequency: daily ? 'Daily (M-F)' : 'Weekly', Disclosure_Date: `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`,
    Merchant_Name: f['COMPANY NAME'], Merchant_Address: [f['BUSINESS ADDRESS'], f['BUSINESS CITY'], f['BUSINESS STATE'], f['BUSINESS ZIP']].filter(Boolean).join(' '),
    Funder_Name: fu.name, Funder_Address: fu.address, Funder_Phone: fu.phone, Funder_Email: fu.email, Reconciliation_Provision: q.Q12, Method_Payment: q.Q13, Fee_Description: q.Q18,
    Description_of_Collateral: q.Q20, DD_Yes_No: q.J7, DD_Amt: textMoney(0), Third_Party_Name: q.G7, Number_of_Payments: textInt(deal.n), Total_Funding_Net: textMoney(recipient + prior),
  };
  if (deal.biweekly) Object.assign(v, { Estimated_Term: textInt(deal.n * 14), Payment_Days: textInt(deal.n * 14), Payment_Frequency: 'BI-Weekly' });
  if (brand !== 'orange' && !daily) v.Payment_Days = q.C35;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [key(k), x == null ? '' : String(x)]));
}

// ---- Word merge (port of the reference _merge_xml / _after_label) ----
const TEXT_RUN = /(<w:t(?: [^>]*)?>)([^<]*)(<\/w:t>)/g;
const FIELD_RUN = /(<w:fldSimple w:instr="[^"]*MERGEFIELD[^"]*">)()([\s\S]*?)(<\/w:fldSimple>)/g;
const RUN = /<w:r\b[^>]*?(?:\/>|>[\s\S]*?<\/w:r>)/g;
const MERGE_NAME = /MERGEFIELD\s+(?:&quot;|")?([^\s&"\\]+)/;
const wt = (value) => value.split('\n').map((p) => `<w:t xml:space="preserve">${esc(p)}</w:t>`).join('<w:br/>');
function setResult(runs, value) {
  let first = true;
  const out = runs.replace(TEXT_RUN, (m, a, b, c) => { if (first) { first = false; return wt(value); } return a + c; });
  return first ? out + `<w:r>${wt(value)}</w:r>` : out;
}
export function mergeXml(xml, valueFor) {
  const missing = [];
  xml = xml.replace(FIELD_RUN, (m, a, _b, runs, end) => { const name = a.match(MERGE_NAME)[1]; const v = valueFor(name); if (v == null) { missing.push(name); return m; } return a + setResult(runs, v) + end; });
  const st = { mode: null, instr: '', value: null, written: false };
  xml = xml.replace(RUN, (r) => {
    if (r.includes('w:fldCharType="begin"')) { Object.assign(st, { mode: 'instr', instr: '', value: null, written: false }); return r; }
    if (st.mode === 'instr') {
      st.instr += [...r.matchAll(/<w:instrText[^>]*>([^<]*)<\/w:instrText>/g)].map((x) => x[1]).join('');
      if (r.includes('w:fldCharType="separate"')) {
        const name = st.instr.match(MERGE_NAME); st.mode = name ? 'result' : null;
        if (name) { st.value = valueFor(name[1]); if (st.value == null) { missing.push(name[1]); st.mode = null; } }
      }
      return r;
    }
    if (r.includes('w:fldCharType="end"')) { let out = r; if (st.mode === 'result' && !st.written) out = `<w:r><w:t xml:space="preserve">${esc(st.value)}</w:t></w:r>` + r; st.mode = null; return out; }
    if (st.mode === 'result') {
      if (!st.written && /<w:t(?: [^>]*)?>/.test(r)) { st.written = true; return setResult(r, st.value); }
      return r.replace(TEXT_RUN, (m, a, b, c) => a + c);
    }
    return r;
  });
  return { xml, missing };
}
function afterLabel(xml, label, value) {
  return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    const runs = [...p.matchAll(/(<w:t(?: [^>]*)?>)([^<]*)(<\/w:t>)/g)];
    let text = '';
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i]; text += r[2];
      if (text.trim() === label) {
        const s2 = r.index + r[1].length, e2 = s2 + r[2].length, rest = runs.slice(i + 1);
        if (!rest.length) return p.slice(0, s2) + esc(r[2] + ' ' + value) + p.slice(e2);
        let out = '', pos = 0;
        rest.forEach((t, j) => { const ts = t.index + t[1].length; out += p.slice(pos, ts) + (j === 0 ? esc(' ' + value) : ''); pos = ts + t[2].length; });
        return out + p.slice(pos);
      }
    }
    return p;
  });
}
const TYPED = { 'epic:VA': { 'Amount of each fixed payment:': 'estimatedpayment', 'Frequency of fixed payments:': 'paymentfrequency' } };

export function mergeDocx(templateBytes, values, { brand, state } = {}) {
  const files = unzipSync(new Uint8Array(templateBytes)), missing = [];
  for (const name of Object.keys(files)) {
    if (name.startsWith('word/') && name.endsWith('.xml')) {
      let xml = strFromU8(files[name]);
      if (xml.includes('MERGEFIELD')) { const r = mergeXml(xml, (n) => values[key(n)]); xml = r.xml; missing.push(...r.missing); }
      if (name === 'word/document.xml' && TYPED[`${brand}:${state}`]) for (const [label, field] of Object.entries(TYPED[`${brand}:${state}`])) xml = afterLabel(xml, label, (values[field] || '').trim());
      if (name === 'word/settings.xml') xml = xml.replace(/<w:mailMerge>[\s\S]*?<\/w:mailMerge>/g, '');
      files[name] = strToU8(xml);
    } else if (name === 'word/_rels/settings.xml.rels') files[name] = strToU8(strFromU8(files[name]).replace(/<Relationship [^>]*mailMergeSource[^>]*\/>/g, ''));
  }
  return { bytes: zipSync(files), missing };
}
export function docText(bytes) {
  const x = strFromU8(unzipSync(new Uint8Array(bytes))['word/document.xml']);
  const lines = [];
  for (const para of x.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) for (const piece of para.split('<w:br/>')) {
    const t = [...piece.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    if (t.trim()) lines.push(t.replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim());
  }
  return lines;
}

// ---- the calculator (xlsx): set input cells on one sheet, make it the open sheet, recalculate on open ----
function colRow(ref) { const m = ref.match(/^([A-Z]+)(\d+)$/); let c = 0; for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [c, +m[2]]; }
export function fillCalculator(templateBytes, { sheet, cells }) {
  const files = unzipSync(new Uint8Array(templateBytes));
  let wb = strFromU8(files['xl/workbook.xml']);
  const rels = strFromU8(files['xl/_rels/workbook.xml.rels']);
  const sheets = [...wb.matchAll(/<sheet\b[^>]*\/>/g)].map((m) => m[0]);
  const idx = sheets.findIndex((s) => s.includes(`name="${esc(sheet)}"`)); if (idx < 0) throw new Error(`No sheet ${sheet} in the calculator`);
  const rid = sheets[idx].match(/r:id="([^"]+)"/)[1];
  const target = rels.match(new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*>`))[0].match(/Target="([^"]+)"/)[1];
  const path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
  let xml = strFromU8(files[path]);
  for (const [ref, value] of Object.entries(cells)) {
    const [col, row] = colRow(ref);
    const inner = typeof value === 'number' ? `<v>${value}</v>` : `<is><t xml:space="preserve">${esc(value)}</t></is>`;
    const type = typeof value === 'number' ? '' : ' t="inlineStr"';
    const cellRe = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
    if (cellRe.test(xml)) { xml = xml.replace(cellRe, (m, attrs) => `<c r="${ref}"${attrs.replace(/\s+t="[^"]*"/, '')}${type}>${inner}</c>`); continue; }
    const rowRe = new RegExp(`<row r="${row}"([^>]*?)(?:/>|>([\\s\\S]*?)</row>)`);
    const cell = `<c r="${ref}"${type}>${inner}</c>`;
    if (rowRe.test(xml)) {
      xml = xml.replace(rowRe, (m, attrs, body = '') => {
        const cs = [...body.matchAll(/<c r="([A-Z]+)\d+"[\s\S]*?(?:\/>|<\/c>)/g)];
        const after = cs.find((c) => colRow(c[1] + row)[0] > col);
        const nb = after ? body.slice(0, after.index) + cell + body.slice(after.index) : body + cell;
        return `<row r="${row}"${attrs.replace(/\/$/, '')}>${nb}</row>`;
      });
    } else {
      const rows = [...xml.matchAll(/<row r="(\d+)"/g)]; const after = rows.find((r) => +r[1] > row);
      const nr = `<row r="${row}">${cell}</row>`;
      xml = after ? xml.slice(0, after.index) + nr + xml.slice(after.index) : xml.replace('</sheetData>', nr + '</sheetData>');
    }
  }
  files[path] = strToU8(xml);
  // open on this sheet, and have Excel recalculate the formulas when the file is opened
  wb = wb.replace(/activeTab="\d+"/, `activeTab="${idx}"`);
  if (!/activeTab=/.test(wb)) wb = wb.replace(/<workbookView\b/, `<workbookView activeTab="${idx}"`);
  wb = /<calcPr\b/.test(wb) ? wb.replace(/<calcPr\b([^>]*?)\s*\/>/, (m, a) => `<calcPr${a.replace(/\s+fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`) : wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  files['xl/workbook.xml'] = strToU8(wb);
  for (const n of Object.keys(files)) if (/^xl\/worksheets\/sheet\d+\.xml$/.test(n) && n !== path) files[n] = strToU8(strFromU8(files[n]).replace(/ tabSelected="1"/, ''));
  if (!/tabSelected="1"/.test(xml)) files[path] = strToU8(xml.replace(/<sheetView\b/, '<sheetView tabSelected="1"'));
  delete files['xl/calcChain.xml'];
  if (files['[Content_Types].xml']) files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml']).replace(/<Override [^>]*calcChain[^>]*\/>/, ''));
  if (files['xl/_rels/workbook.xml.rels']) files['xl/_rels/workbook.xml.rels'] = strToU8(strFromU8(files['xl/_rels/workbook.xml.rels']).replace(/<Relationship [^>]*calcChain[^>]*\/>/, ''));
  return zipSync(files);
}
export { nextBusinessDay };

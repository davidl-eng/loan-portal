// NACHA (ACH) file builder, matched to the bank's own file layout:
//   one batch per originator (company ID + entry description), an optional 705 addenda record on each entry
//   repeating the description, trace numbers that keep counting from one file to the next, CRLF line ends.
const A = (v, n) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 .,&/()'-]/g, ' ').slice(0, n).padEnd(n, ' ');
const Ak = (v, n) => String(v ?? '').replace(/[^A-Za-z0-9 .,&/()'-]/g, ' ').slice(0, n).padEnd(n, ' '); // keeps case, as the bank's file does
const Z = (v, n) => String(v).replace(/\D/g, '').padStart(n, '0').slice(-n);
const ymd = (x) => x.slice(2, 4) + x.slice(5, 7) + x.slice(8, 10);

/*
  file: { odfiRouting, odfiName, immOrigin, originName, refCode, fileDate 'YYYY-MM-DD', hhmm 'HHMM', fileIdMod, effective 'YYYY-MM-DD',
          addenda (bool), startSeq (number: first trace sequence) }
  batches: [{ companyName, companyId, sec, desc, credit (bool), entries: [{ routing, account, type, amount, indId, name }] }]
  Returns { text, lines, totals: { debit, credit, count, entryAddenda, hash, batches: [...] }, bad, nextSeq } and sets entry.trace.
*/
export function buildFile(file, batches) {
  const odfi8 = Z(file.odfiRouting, 9).slice(0, 8); const L = [];
  const eff = file.effective; const keepCase = file.keepCase !== false;
  const T = keepCase ? Ak : A;
  L.push('1' + '01' + ' ' + Z(file.odfiRouting, 9) + String(file.immOrigin || '').replace(/\s/g, '').slice(0, 10).padStart(10, ' ')
    + ymd(file.fileDate) + Z(file.hhmm, 4) + A(file.fileIdMod || 'A', 1) + '094' + '10' + '1' + T(file.odfiName, 23) + T(file.originName, 23) + T(file.refCode ?? '', 8));
  let seq = Number(file.startSeq) || 1, bn = 0, totEA = 0, totH = 0, totD = 0, totC = 0; const sums = [];
  for (const b of batches) {
    if (!b.entries.length) continue; bn++; const sc = b.credit ? '220' : '225';
    L.push('5' + sc + T(b.companyName, 16) + A('', 20) + T(b.companyId, 10) + A(b.sec || 'CCD', 3) + T(b.desc, 10) + A(ymd(eff), 6) + ymd(eff) + '   ' + '1' + odfi8 + Z(bn, 7));
    let h = 0, d = 0, c = 0, ea = 0;
    for (const e of b.entries) {
      const tc = (e.type === 'savings' ? '3' : '2') + (b.credit ? '2' : '7'); const cents = Math.round(e.amount * 100);
      e.trace = odfi8 + Z(seq, 7);
      L.push('6' + tc + e.routing.slice(0, 8) + e.routing[8] + T(e.account, 17) + Z(cents, 10) + T(e.indId, 15) + T(e.name, 22) + '  ' + (file.addenda ? '1' : '0') + e.trace);
      ea++;
      if (file.addenda) { L.push('705' + T(b.desc, 80) + '0001' + Z(seq, 7)); ea++; }
      seq++; h += +e.routing.slice(0, 8); b.credit ? (c += cents) : (d += cents);
    }
    L.push('8' + sc + Z(ea, 6) + Z(h % 1e10, 10) + Z(d, 12) + Z(c, 12) + T(b.companyId, 10) + A('', 19) + A('', 6) + odfi8 + Z(bn, 7));
    sums.push({ companyName: b.companyName, companyId: b.companyId, desc: b.desc, credit: !!b.credit, count: b.entries.length, total: (d + c) / 100, hash: h % 1e10 });
    totEA += ea; totH += h; totD += d; totC += c;
  }
  const blocks = Math.ceil((L.length + 1) / 10);
  L.push('9' + Z(bn, 6) + Z(blocks, 6) + Z(totEA, 8) + Z(totH % 1e10, 10) + Z(totD, 12) + Z(totC, 12) + A('', 39));
  while (L.length % 10) L.push('9'.repeat(94));
  return { text: L.join('\r\n') + '\r\n', lines: L, bad: L.some((l) => l.length !== 94), nextSeq: seq,
    totals: { debit: totD / 100, credit: totC / 100, count: sums.reduce((s, b) => s + b.count, 0), entryAddenda: totEA, hash: totH % 1e10, blocks, batches: sums } };
}

// Reads a file back and returns its control totals, so a file can be checked before it goes to the bank.
export function readFile(text) {
  const L = String(text).split(/\r?\n/).filter((l) => l.length); const out = { batches: [], entries: 0, debit: 0, credit: 0, errors: [] };
  L.forEach((l, i) => { if (l.length !== 94) out.errors.push(`Line ${i + 1} is ${l.length} characters, not 94`); });
  for (const l of L) {
    if (l[0] === '5') out.batches.push({ companyName: l.slice(4, 20).trim(), companyId: l.slice(40, 50).trim(), desc: l.slice(53, 63).trim(), count: 0, total: 0 });
    if (l[0] === '6') { const b = out.batches[out.batches.length - 1]; const amt = Number(l.slice(29, 39)) / 100; b.count++; b.total = Math.round((b.total + amt) * 100) / 100; out.entries++; }
    if (l[0] === '9' && l[1] !== '9') { out.control = { batches: +l.slice(1, 7), blocks: +l.slice(7, 13), entryAddenda: +l.slice(13, 21), hash: +l.slice(21, 31), debit: +l.slice(31, 43) / 100, credit: +l.slice(43, 55) / 100 }; }
  }
  out.debit = Math.round(out.batches.reduce((s, b) => s + b.total, 0) * 100) / 100;
  return out;
}

// ---------- the bank's daily-debit spreadsheet ----------
// Columns (by header name): ID Number, Name, ABA/Routing Number, Account Number, Acc Type, Amount, ID+Suffix, Batch Descrip, Debit Type, Status
const abaOk = (r) => { if (!/^\d{9}$/.test(r || '')) return false; const d = r.split('').map(Number); return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8])) % 10 === 0; };
export function parseDebitSheet(aoa) {
  const h = (aoa[0] || []).map((v) => String(v ?? '').toLowerCase().trim());
  const col = (...res) => { for (const re of res) { const i = h.findIndex((v) => re.test(v)); if (i >= 0) return i; } return -1; };
  const C = { id: col(/^id number/), name: col(/^name$/), routing: col(/aba|routing/), account: col(/account number|acct/), type: col(/acc type|account type/),
    amount: col(/^amount/), idSuffix: col(/id\+suffix|suffix/), desc: col(/batch descrip/, /^addenda/, /^filter/), debitType: col(/debit type/), status: col(/^status/) };
  const missing = Object.entries(C).filter(([k, v]) => v < 0 && !['type', 'debitType', 'status', 'idSuffix', 'name'].includes(k)).map(([k]) => k);
  if (missing.length) return { error: `Missing column(s): ${missing.join(', ')}. The first row must have the sheet's headers.` };
  const g = (r, k) => (C[k] < 0 ? '' : r[C[k]]);
  const rows = []; const seen = {};
  aoa.slice(1).forEach((r, i) => {
    if (!r.some((v) => String(v ?? '').trim())) return;
    const x = { n: i + 2, id: String(g(r, 'id') ?? '').trim(), name: String(g(r, 'name') ?? '').trim(), routing: String(g(r, 'routing') ?? '').replace(/\D/g, '').padStart(9, '0'),
      account: String(g(r, 'account') ?? '').replace(/[\s-]/g, ''), type: /sav/i.test(String(g(r, 'type'))) ? 'savings' : 'checking',
      amount: Math.round(Number(String(g(r, 'amount') ?? '').replace(/[$,\s]/g, '')) * 100) / 100, idSuffix: String(g(r, 'idSuffix') ?? '').trim(),
      desc: String(g(r, 'desc') ?? '').trim(), debitType: String(g(r, 'debitType') ?? '').trim(), status: String(g(r, 'status') ?? 'Active').trim() || 'Active', warn: [] };
    x.indId = x.idSuffix || x.id;
    x.active = /^active$/i.test(x.status);
    if (!abaOk(x.routing)) x.warn.push('Routing number fails check digit');
    if (!/^[0-9A-Za-z]{1,17}$/.test(x.account)) x.warn.push('Account number missing or not 1–17 letters/digits');
    if (!(x.amount > 0)) x.warn.push('Amount missing or not above zero');
    if (!x.desc) x.warn.push('No batch description');
    if (x.idSuffix && x.id && !x.idSuffix.startsWith(x.id)) x.warn.push(`ID+Suffix "${x.idSuffix}" doesn't match ID Number ${x.id}`);
    if (x.name && x.id && x.name !== x.id && !x.name.startsWith(x.id.split('-')[0])) x.warn.push(`Name "${x.name}" doesn't match ID ${x.id}`);
    // Repeats are often intended (split debits), so they are notes, not warnings, unless the bank account differs.
    x.note = [];
    if (x.active) { const k = x.id; const p = seen[k];
      if (!p) seen[k] = x;
      else if (p.account !== x.account || p.routing !== x.routing) x.warn.push(`Same ID as row ${p.n} but a different bank account`);
      else if (p.amount === x.amount) x.note.push(`Repeat of row ${p.n}`); }
    rows.push(x);
  });
  return { rows };
}

// Groups active rows into one batch per description (in alphabetical order, entries in sheet order).
export function sheetBatches(rows, originators) {
  const by = {}; for (const x of rows) if (x.active && !x.warn.some((w) => /check digit|Account number|Amount/.test(w))) (by[x.desc] ||= []).push(x);
  const unknown = Object.keys(by).filter((d) => !originators[d]);
  const batches = Object.keys(by).sort().filter((d) => originators[d]).map((d) => ({ ...originators[d], desc: d, credit: false,
    entries: by[d].map((x) => ({ routing: x.routing, account: x.account, type: x.type, amount: x.amount, indId: x.indId, name: x.name || x.id, row: x.n })) }));
  return { batches, unknown };
}

// ---------- "All Totals": per brand, debits by Daily / weekday / Next Day / Same Day, and each weekday's batch total ----------
export const TOTAL_ROWS = ['Daily', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Next Day', 'Same Day'];
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
// "Daily Orange-D" -> { when: 'Daily', brand: 'Orange' }; "Next Day Epic-N" -> { when: 'Next Day', brand: 'Epic' }
export function splitDebitType(t) {
  const m = String(t || '').trim().match(/^(.*?)\s+(\S+?)-\w+$/);
  if (!m) return { when: 'Other', brand: 'No debit type' };
  const w = m[1].toLowerCase().replace(/\s+/g, ' ');
  const when = TOTAL_ROWS.find((x) => x.toLowerCase() === w) || (/next/.test(w) ? 'Next Day' : /same/.test(w) ? 'Same Day' : /bi-?weekly|monthly|irreg/.test(w) ? 'Other' : 'Other');
  return { when, brand: m[2] };
}
// rows: [{ debitType, amount, active }] -> { brands: [name], cell: {brand: {when: {n, amt}}}, batch: {brand: {weekday: amt}} }
export function brandTotals(rows) {
  const cell = {};
  for (const r of rows) {
    if (r.active === false) continue;
    const { when, brand } = splitDebitType(r.debitType);
    const c = ((cell[brand] ||= {})[when] ||= { n: 0, amt: 0 }); c.n++; c.amt = Math.round((c.amt + Number(r.amount || 0)) * 100) / 100;
  }
  const batch = {};
  for (const [b, w] of Object.entries(cell)) { batch[b] = {}; for (const d of WEEKDAYS) batch[b][d] = Math.round(((w.Daily?.amt || 0) + (w[d]?.amt || 0)) * 100) / 100; }
  const brands = Object.keys(cell).sort((x, y) => Object.values(cell[y]).reduce((s, c) => s + c.amt, 0) - Object.values(cell[x]).reduce((s, c) => s + c.amt, 0));
  return { brands, cell, batch };
}

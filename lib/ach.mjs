// Accounting logic: ACH (NACHA) files, bank activity matching, the daily cash report and the journal.
// Pure functions, ported from the prototype, so they can be tested without a database.
import { r2, d2n, n2d } from './engine.mjs';

export const RCODES = { R01: 'Insufficient funds', R02: 'Account closed', R03: 'No account / unable to locate', R04: 'Invalid account number',
  R07: 'Authorization revoked', R08: 'Payment stopped', R09: 'Uncollected funds', R10: 'Customer advises not authorized', R16: 'Account frozen',
  R20: 'Non-transaction account', R29: 'Corporate customer advises not authorized' };

export function abaOk(r) {
  if (!/^\d{9}$/.test(r || '')) return false;
  const d = r.split('').map(Number);
  return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8])) % 10 === 0;
}
export function nextBizDay(d) { let n = d2n(d) + 1; while ([0, 6].includes(new Date(n * 864e5).getUTCDay())) n++; return n2d(n); }
export const settingsReady = (s) => !!(s && abaOk(s.odfi_routing) && s.company_id && s.origin_name && s.odfi_name);

// items: [{credit, routing, account, type, amount, name, indId}]; s: ach_settings row; fileDate 'YYYY-MM-DD', hhmm 'HHMM'
export function buildNacha(items, eff, s, fileDate, hhmm, fileIdMod = 'A') {
  const A = (v, n) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9 .,&/()'-]/g, ' ').slice(0, n).padEnd(n, ' ');
  const Z = (v, n) => String(v).replace(/\D/g, '').padStart(n, '0').slice(-n);
  const ymd = (x) => x.slice(2, 4) + x.slice(5, 7) + x.slice(8, 10);
  const odfi8 = Z(s.odfi_routing, 9).slice(0, 8); const L = [];
  L.push('1' + '01' + ' ' + Z(s.odfi_routing, 9) + String(s.imm_origin || s.company_id || '').replace(/\s/g, '').slice(0, 10).padStart(10, ' ')
    + ymd(fileDate) + hhmm + A(fileIdMod, 1) + '094' + '10' + '1' + A(s.odfi_name, 23) + A(s.origin_name, 23) + A('', 8));
  let bn = 0, totE = 0, totH = 0, totD = 0, totC = 0, seq = 0;
  for (const credit of [false, true]) {
    const its = items.filter((i) => !!i.credit === credit); if (!its.length) continue; bn++; const sc = credit ? '220' : '225';
    L.push('5' + sc + A(s.origin_name, 16) + A('', 20) + A(s.company_id, 10) + A(s.sec || 'CCD', 3) + A(credit ? s.credit_desc : s.debit_desc, 10)
      + A(ymd(eff), 6) + ymd(eff) + '   ' + '1' + odfi8 + Z(bn, 7));
    let h = 0, d = 0, c = 0;
    for (const it of its) {
      seq++; const tc = (it.type === 'savings' ? '3' : '2') + (credit ? '2' : '7'); const cents = Math.round(it.amount * 100);
      it.trace = odfi8 + Z(seq, 7);
      L.push('6' + tc + it.routing.slice(0, 8) + it.routing[8] + A(it.account, 17) + Z(cents, 10) + A(it.indId, 15) + A(it.name, 22) + '  ' + '0' + it.trace);
      h += +it.routing.slice(0, 8); credit ? (c += cents) : (d += cents);
    }
    L.push('8' + sc + Z(its.length, 6) + Z(h % 1e10, 10) + Z(d, 12) + Z(c, 12) + A(s.company_id, 10) + A('', 19) + A('', 6) + odfi8 + Z(bn, 7));
    totE += its.length; totH += h; totD += d; totC += c;
  }
  const blocks = Math.ceil((L.length + 1) / 10);
  L.push('9' + Z(bn, 6) + Z(blocks, 6) + Z(totE, 8) + Z(totH % 1e10, 10) + Z(totD, 12) + Z(totC, 12) + A('', 39));
  while (L.length % 10) L.push('9'.repeat(94));
  return { text: L.join('\r\n') + '\r\n', totD: totD / 100, totC: totC / 100, count: totE, bad: L.some((l) => l.length !== 94) };
}

// ---------- bank activity file ----------
export const BK_COLS = ['Deal ID', 'Date', 'Amount', 'Code', 'Trace / reference', 'Note'];
export function bkCode(v) {
  const s = String(v ?? '').trim().toUpperCase(); const m = s.match(/\bR\d\d\b/) || s.match(/^R\d\d/); if (m) return m[0];
  if (/^(C|CLR|CLEARED|CLEAR|PAID|SETTLED|POSTED|OK|SUCCESS|COMPLETED?)$/.test(s) || /CLEAR|SETTLED|PAID/.test(s)) return 'CLEARED';
  return s ? '?' : '';
}
export function parseDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v)) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 20000 && v < 80000) return n2d(Math.round(v) - 25569); // Excel serial date
  const s = String(v).trim(); let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/))) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  return null;
}
function bkHeader(rows) {
  const h = (rows[0] || []).map((v) => String(v ?? '').toLowerCase());
  if (!h.some((v) => /deal|date|amount|code|status/.test(v))) return { map: [0, 1, 2, 3, 4, 5], rows };
  const f = (re) => h.findIndex((v) => re.test(v));
  return { map: [f(/deal|account|id/), f(/date/), f(/amount|amt/), f(/code|status|result|reason/), f(/trace|ref/), f(/note|desc|memo/)], rows: rows.slice(1) };
}
// aoa: rows of cells. accounts: engine accounts (with dealId, payments, nsfFee). assign: {rowNumber: accountId}
export function matchBankRows(aoa, accounts, assign = {}) {
  const used = new Set(); const { map, rows } = bkHeader(aoa);
  const byDeal = (x) => accounts.find((a) => a.dealId.toUpperCase() === String(x).trim().toUpperCase());
  return rows.filter((r) => r.some((v) => String(v ?? '').trim())).map((raw, i) => {
    const g = (k) => (map[k] < 0 ? '' : String(raw[map[k]] ?? '').trim());
    const x = { n: i + 1, dealRaw: g(0), date: parseDate(map[1] < 0 ? '' : raw[map[1]]), amount: r2(Math.abs(parseFloat(g(2).replace(/[$,\s()]/g, '')) || 0)),
      codeRaw: g(3), ref: g(4), note: g(5), res: '', kind: 'bad' };
    x.code = bkCode(x.codeRaw);
    const a = assign[x.n] ? accounts.find((y) => y.id === assign[x.n]) : byDeal(x.dealRaw);
    if (a) { x.accountId = a.id; x.dealId = a.dealId; x.name = a.name; }
    if (!a) { x.res = x.dealRaw ? `Deal ID ${x.dealRaw} not found` : 'Missing Deal ID'; return x; }
    if (!x.date) { x.res = 'Bad or missing date'; return x; }
    if (!(x.amount > 0)) { x.res = 'Bad amount'; return x; }
    if (x.code === '?' || !x.code) { x.res = 'Code must be CLEARED or an R-code (R01, R08 …)'; return x; }
    const same = a.payments.filter((p) => Math.abs(p.amount - x.amount) < 0.005);   // duplicate checks look at every payment
    const pays = same.filter((p) => !used.has(p.id));                                  // matching skips ones already matched in this file
    const dd = (p) => Math.abs(d2n(p.date) - d2n(x.date));
    const byRef = (p) => !!x.ref && (p.ref === x.ref || p.trace === x.ref || p.bankRef === x.ref);
    if (x.code === 'CLEARED') {
      if (same.find((p) => p.status === 'cleared' && (byRef(p) || ((p.clearDate || p.date) === x.date && !x.ref)))) { x.kind = 'dup'; x.res = 'Already cleared, skipped'; return x; }
      const p = pays.filter((p) => p.status === 'pending' && (byRef(p) || dd(p) <= 7)).sort((m, n) => (byRef(n) - byRef(m)) || dd(m) - dd(n))[0];
      if (p) { x.paymentId = p.id; x.payDate = p.date; used.add(p.id); x.kind = 'clear'; x.res = `Clears pending debit of ${p.date}`; return x; }
      x.kind = 'new'; x.res = 'New payment (nothing pending to match)'; return x;
    }
    if (same.find((p) => p.status === 'returned' && p.retCode === x.code && (byRef(p) || dd(p) <= 10))) { x.kind = 'dup'; x.res = 'Already returned, skipped'; return x; }
    const p = pays.filter((p) => p.status !== 'returned' && (byRef(p) || (p.date <= x.date && dd(p) <= 10))).sort((m, n) => (byRef(n) - byRef(m)) || dd(m) - dd(n))[0];
    if (!p) { x.res = `No payment of $${x.amount.toFixed(2)} within 10 days before this return`; return x; }
    x.paymentId = p.id; x.payDate = p.date; used.add(p.id); x.kind = 'ret';
    x.res = `Bounces ${p.date} payment · ${x.code}${RCODES[x.code] ? ' ' + RCODES[x.code] : ''} · $${(a.nsfFee ?? 35).toFixed(2)} fee`;
    return x;
  });
}

// ---------- daily cash report ----------
// list: [{a, c}] from loadAll (c computed as of the day after the effective date); banks: {accountId: {ok, label}}
export function dailyData(list, D, incPast, banks, computeAt) {
  const E = nextBizDay(D); const deals = [], det = []; const codes = {};
  const addCode = (k, amt) => { const c = codes[k] || (codes[k] = { n: 0, amt: 0 }); c.n++; c.amt = r2(c.amt + amt); };
  for (const { a } of list) {
    if (a.status === 'closed') continue;
    const c = computeAt(a, n2d(d2n(E) + 1)); const op = (i) => i.due - i.pInt - i.pPrin - i.pendInt - i.pendPrin;
    const sched = r2(c.inst.filter((i) => i.date > D && i.date <= E).reduce((s, i) => s + op(i), 0));
    const past = r2(c.inst.filter((i) => i.date <= D).reduce((s, i) => s + op(i), 0));
    const fees = r2(c.fees.reduce((s, f) => s + f.amount - f.paid - (f.pend || 0), 0));
    const debit = r2(Math.max(0, sched + (incPast ? past + fees : 0)));
    const cl = a.payments.filter((p) => p.status === 'cleared' && (p.clearDate || p.date) === D);
    const rt = a.payments.filter((p) => p.status === 'returned' && p.retDate === D);
    const inproc = a.payments.filter((p) => p.status === 'pending');
    const cr = a.draws.filter((d) => !d.disbursed).map((d) => ({ d, net: c.perDraw[d.id].net, n: a.draws.indexOf(d) + 1 }));
    const b = banks[a.id] || { ok: false, label: '' };
    cl.forEach((p) => { addCode('CLEARED', p.amount); det.push(['Money in', 'Cleared', a.dealId, a.name, 'CLEARED', '', p.amount, p.clearDate || p.date, p.trace || p.ref || '']); });
    rt.forEach((p) => { addCode(p.retCode || 'R??', p.amount); det.push(['Money in', 'Returned (bounce)', a.dealId, a.name, p.retCode || '', RCODES[p.retCode] || '', -p.amount, p.retDate, p.trace || p.ref || '']); });
    inproc.forEach((p) => det.push(['Money in', 'In process (initiated, not settled)', a.dealId, a.name, 'PENDING', '', p.amount, p.date, p.trace || p.ref || '']));
    if (debit > 0.004) det.push(['To initiate', 'ACH debit (collect)', a.dealId, a.name, 'DEBIT', sched > 0.004 && incPast && past + fees > 0.004 ? 'Scheduled + past due/fees' : sched > 0.004 ? 'Scheduled' : 'Past due / fees', debit, E, b.label]);
    cr.forEach((x) => det.push(['To initiate', 'Draw to fund', a.dealId, a.name, 'CREDIT', 'Draw ' + x.n, -x.net, E, b.label]));
    const d = { id: a.id, dealId: a.dealId, name: a.name, sched, past, fees, debit, okBank: b.ok, bank: b.label,
      cleared: r2(cl.reduce((s, p) => s + p.amount, 0)), ret: r2(rt.reduce((s, p) => s + p.amount, 0)), retCodes: [...new Set(rt.map((p) => p.retCode))].join(', '),
      inproc: r2(inproc.reduce((s, p) => s + p.amount, 0)), credit: r2(cr.reduce((s, x) => s + x.net, 0)), credits: cr.map((x) => ({ drawId: x.d.id, n: x.n, net: x.net })) };
    d.any = !!(d.debit || d.cleared || d.ret || d.inproc || d.credit); deals.push(d);
  }
  return { D, E, deals, det, codes };
}

// ---------- journal ----------
const paySplit = (c, p) => { const al = c.alloc[p.id] || []; const s = (k) => al.filter((x) => x.k === k).reduce((t, x) => t + x.amt, 0); return { prin: s('prin'), int: s('int'), fee: s('fee') + s('credit') }; };
export function journalRows(list) {
  const rows = [];
  for (const { a, c } of list) {
    a.draws.forEach((d, i) => { const p = c.perDraw[d.id];
      rows.push({ date: d.date, dealId: a.dealId, name: a.name, accountId: a.id, type: 'Draw', memo: `Draw ${i + 1} · ${d.term} wks`, ref: d.disbursedRef || '',
        amount: d.amount, cashIn: 0, cashOut: d.disbursed ? p.net : 0, prin: d.amount, fin: 0, fee: r2(p.fee + p.orig), status: d.disbursed ? 'Funded' : 'Awaiting funding' }); });
    a.payments.forEach((p) => { const s = paySplit(c, p); const ret = p.status === 'returned';
      rows.push({ date: p.date, dealId: a.dealId, name: a.name, accountId: a.id, type: p.kind === 'paydown' ? 'Paydown' : 'Payment',
        memo: (p.method || 'ACH') + (p.retCode ? ' · ' + p.retCode + ' ' + (RCODES[p.retCode] || '') : p.note ? ' · ' + p.note : ''), ref: p.ref || p.trace || '',
        amount: p.amount, cashIn: p.status === 'cleared' ? p.amount : 0, cashOut: 0, prin: ret ? 0 : -r2(s.prin), fin: ret ? 0 : r2(s.int), fee: ret ? 0 : r2(s.fee), status: p.status }); });
    c.fees.forEach((f) => rows.push({ date: f.date, dealId: a.dealId, name: a.name, accountId: a.id, type: 'Fee billed', memo: f.desc, ref: '', amount: f.amount,
      cashIn: 0, cashOut: 0, prin: 0, fin: 0, fee: 0, status: f.paid >= f.amount - 0.004 ? 'Paid' : 'Open' }));
  }
  return rows.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
}
// Double-entry lines. Chart-of-accounts numbers are placeholders to map to your books.
export function glLines(rows) {
  const L = []; const add = (r, acc, nm, dr, cr) => { if (Math.abs(dr) > 0.004 || Math.abs(cr) > 0.004) L.push([r.date, r.dealId, r.name, r.type, r.ref, acc, nm, dr ? r2(dr) : 0, cr ? r2(cr) : 0]); };
  for (const r of [...rows].reverse()) {
    if (r.type === 'Draw' && r.status === 'Funded') { add(r, '1200', 'Advances receivable', r.amount, 0); add(r, '1000', 'Cash - operating', 0, r.cashOut); add(r, '4100', 'Draw fee income', 0, r.fee); }
    if ((r.type === 'Payment' || r.type === 'Paydown') && r.status === 'cleared') {
      add(r, '1000', 'Cash - operating', r.cashIn, 0); add(r, '1200', 'Advances receivable', 0, -r.prin); add(r, '4000', 'Finance income (interest / discount)', 0, r.fin);
      add(r, '1300', 'Fees receivable', 0, r.fee); add(r, '2200', 'Unapplied customer funds', 0, r2(r.cashIn + r.prin - r.fin - r.fee));
    }
    if (r.type === 'Fee billed') { add(r, '1300', 'Fees receivable', r.amount, 0); add(r, '4200', 'Fee income', 0, r.amount); }
  }
  return L;
}

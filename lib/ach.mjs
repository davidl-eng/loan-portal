// Accounting logic: ACH (NACHA) files, bank activity matching, the daily cash report and the journal.
// Pure functions, ported from the prototype, so they can be tested without a database.
import { r2, d2n, n2d, compute, nextBiz, DAYS } from './engine.mjs';
import { buildFile } from './nacha.mjs';

export const RCODES = { R01: 'Insufficient funds', R02: 'Account closed', R03: 'No account / unable to locate', R04: 'Invalid account number',
  R07: 'Authorization revoked', R08: 'Payment stopped', R09: 'Uncollected funds', R10: 'Customer advises not authorized', R16: 'Account frozen',
  R20: 'Non-transaction account', R29: 'Corporate customer advises not authorized' };

export function abaOk(r) {
  if (!/^\d{9}$/.test(r || '')) return false;
  const d = r.split('').map(Number);
  return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + (d[2] + d[5] + d[8])) % 10 === 0;
}
// next banking day: skips weekends and federal bank holidays (the same calendar the payment schedule uses)
export function nextBizDay(d) { return n2d(nextBiz(d2n(d))); }
export const settingsReady = (s) => !!(s && abaOk(s.odfi_routing) && s.company_id && s.origin_name && s.odfi_name);

// Portal debits and draw credits in the bank's file layout (see nacha.mjs). s: ach_settings row.
// items: [{credit, routing, account, type, amount, name, indId}]; sets item.trace. Returns totals and nextSeq.
// An item with an `orig` ({ code, company_name, company_id, sec }) goes in that company's batch (the deal's brand batch, e.g. TrlnPmt);
// items without one use the company on the ACH settings tab. Batches: per company (by code), debits then credits.
export function buildNacha(items, eff, s, fileDate, hhmm, fileIdMod = 'A') {
  const key = (i) => i.orig?.code || '';
  const codes = [...new Set(items.map(key))].sort();
  const batches = codes.flatMap((code) => [false, true].map((credit) => {
    const o = items.find((i) => key(i) === code)?.orig;
    return { companyName: o ? o.company_name : s.origin_name, companyId: o ? o.company_id : s.company_id, sec: (o && o.sec) || s.sec || 'CCD', desc: credit ? s.credit_desc : s.debit_desc, credit,
      entries: items.filter((i) => key(i) === code && !!i.credit === credit) };
  }));
  const f = buildFile({ odfiRouting: s.odfi_routing, odfiName: s.odfi_name, immOrigin: s.imm_origin || s.company_id, originName: s.origin_name, refCode: s.file_ref ?? '',
    fileDate, hhmm, fileIdMod, effective: eff, addenda: s.addenda !== false, startSeq: s.next_trace || 1 }, batches);
  return { text: f.text, totD: f.totals.debit, totC: f.totals.credit, count: f.totals.count, bad: f.bad, nextSeq: f.nextSeq };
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
    const same = a.payments.filter((p) => p.method !== 'Discount' && Math.abs(p.amount - x.amount) < 0.005);   // duplicate checks look at every payment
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
    const p = pays.filter((p) => p.status !== 'returned' && p.status !== 'reversed' && p.method !== 'Discount' && (byRef(p) || (p.date <= x.date && dd(p) <= 10))).sort((m, n) => (byRef(n) - byRef(m)) || dd(m) - dd(n))[0];
    if (!p) { x.res = `No payment of $${x.amount.toFixed(2)} within 10 days before this return`; return x; }
    x.paymentId = p.id; x.payDate = p.date; used.add(p.id); x.kind = 'ret';
    x.res = `Bounces ${p.date} payment · ${x.code}${RCODES[x.code] ? ' ' + RCODES[x.code] : ''} · $${(a.nsfFee ?? 35).toFixed(2)} fee`;
    return x;
  });
}

// ---------- bank accounts ----------
// rows: active bank_accounts (id, account_id, bank_name, routing, last4, is_primary, nickname) -> {accountId: primary + all of the deal's accounts}
export function bankMap(rows) {
  const out = {};
  for (const b of rows || []) {
    const v = { id: b.id, ok: abaOk(b.routing) && !!b.last4, label: `${b.nickname ? b.nickname + ' · ' : ''}${b.bank_name || 'Bank'} ••${b.last4 || '??'}` };
    const m = out[b.account_id] || (out[b.account_id] = { ok: false, label: '', id: null, list: {} });
    m.list[b.id] = v;
    if (b.is_primary !== false || !m.id) { if (b.is_primary !== false || !m.primary) Object.assign(m, { ok: v.ok, label: v.label, id: v.id, primary: b.is_primary !== false }); }
  }
  return out;
}
// Which bank account a debit on date E comes from: the latest active instruction naming an account that covers E, else the primary.
// The bank account an instruction names for date E ("debit from another account"), or null for the deal's primary account.
export function instrBankId(a, E) {
  return (a.changes || []).filter((c) => c.bankId && (c.kind === 'extra' ? c.start === E : E >= c.start && (!c.end || E <= c.end))).at(-1)?.bankId || null;
}

export function bankOn(a, E, banks) {
  const m = banks[a.id] || { ok: false, label: '', id: null, list: {} };
  const x = (a.changes || []).filter((c) => c.bankId && (c.kind === 'extra' ? c.start === E : E >= c.start && (!c.end || E <= c.end))).at(-1);
  if (!x) return { ...m, byInstr: false };
  const b = m.list[x.bankId] || { id: x.bankId, ok: false, label: 'account no longer on file' };
  return { ...b, byInstr: true };
}

// ---------- daily cash report ----------
// list: [{a, c}] from loadAll (c computed as of the day after the effective date); banks: {accountId: {ok, label}}
// Deals loaded from MCA Suite to check the math (deal ID TEST-…) are never debited.
export const isTestDeal = (a) => /^TEST-/.test(a.dealId || '');

export function dailyData(list, D, incPast, banks, computeAt) {
  const E = nextBizDay(D); const deals = [], det = []; const codes = {};
  const addCode = (k, amt) => { const c = codes[k] || (codes[k] = { n: 0, amt: 0 }); c.n++; c.amt = r2(c.amt + amt); };
  for (const { a } of list) {
    if (a.status === 'closed' || isTestDeal(a)) continue;
    const c = computeAt(a, n2d(d2n(E) + 1)); const op = (i) => i.due - i.pInt - i.pPrin - i.pendInt - i.pendPrin;
    const sched = r2(c.inst.filter((i) => i.date > D && i.date <= E).reduce((s, i) => s + op(i), 0));
    const past = r2(c.inst.filter((i) => i.date <= D).reduce((s, i) => s + op(i), 0));
    const fees = r2(c.fees.reduce((s, f) => s + f.amount - f.paid - (f.pend || 0), 0));
    // debit instructions: a higher amount on a payment date collects the difference; a one-time extra debit is added on its date
    let schedAdj = sched; const notes = [];
    const amt = (a.changes || []).filter((x) => x.kind === 'amount' && E >= x.start && (!x.end || E <= x.end)).at(-1);
    if (amt && sched > 0.004 && amt.amount > sched) { schedAdj = r2(amt.amount); notes.push(`raised to ${amt.amount.toFixed(2)} by instruction`); }
    else if (amt && sched > 0.004 && amt.start === E && amt.end === E) notes.push(`set to ${amt.amount.toFixed(2)} by instruction`);
    const extra = r2((a.changes || []).filter((x) => x.kind === 'extra' && x.start === E).reduce((t, x) => t + x.amount, 0));
    if (extra > 0) notes.push(`one-time debit ${extra.toFixed(2)} by instruction`);
    if ((a.changes || []).some((x) => x.kind === 'skip' && E >= x.start && E <= (x.end || x.start))) notes.push('payment skipped by instruction');
    const debit = r2(Math.max(0, schedAdj + extra + (incPast ? past + fees : 0)));
    const cl = a.payments.filter((p) => p.status === 'cleared' && p.method !== 'Discount' && (p.clearDate || p.date) === D);
    const rt = a.payments.filter((p) => p.status === 'returned' && p.retDate === D);
    const inproc = a.payments.filter((p) => p.status === 'pending' && p.method !== 'Discount');
    const cr = a.draws.filter((d) => !d.disbursed).map((d) => ({ d, net: c.perDraw[d.id].net, n: a.draws.indexOf(d) + 1 }));
    const b = bankOn(a, E, banks);
    if (b.byInstr && debit > 0.004) notes.push(`from ${b.label} by instruction`);
    cl.forEach((p) => { addCode('CLEARED', p.amount); det.push(['Money in', 'Cleared', a.dealId, a.name, 'CLEARED', '', p.amount, p.clearDate || p.date, p.trace || p.ref || '']); });
    rt.forEach((p) => { addCode(p.retCode || 'R??', p.amount); det.push(['Money in', 'Returned (bounce)', a.dealId, a.name, p.retCode || '', RCODES[p.retCode] || '', -p.amount, p.retDate, p.trace || p.ref || '']); });
    inproc.forEach((p) => det.push(['Money in', 'In process (initiated, not settled)', a.dealId, a.name, 'PENDING', '', p.amount, p.date, p.trace || p.ref || '']));
    if (debit > 0.004) det.push(['To initiate', 'ACH debit (collect)', a.dealId, a.name, 'DEBIT', [sched > 0.004 && incPast && past + fees > 0.004 ? 'Scheduled + past due/fees' : sched > 0.004 ? 'Scheduled' : extra > 0 ? 'One-time debit' : 'Past due / fees', ...notes].join('; '), debit, E, b.label]);
    cr.forEach((x) => det.push(['To initiate', 'Draw to fund', a.dealId, a.name, 'CREDIT', 'Draw ' + x.n, -x.net, E, b.label]));
    const d = { id: a.id, dealId: a.dealId, name: a.name, sched: r2(schedAdj + extra), past, fees, debit, instr: notes.join('; '), okBank: b.ok, bank: b.label, bankId: b.id || null,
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
    a.payments.forEach((p) => {
      // A payment that cleared and was later bounced or reversed keeps its original entry, plus an offsetting entry on the
      // day it was undone, so a closed month never changes. Its split is worked out as if it were still cleared.
      const undone = (p.status === 'reversed' || (p.status === 'returned' && p.clearDate)) && p.method !== 'Discount';
      if (undone) {
        const s = paySplit(compute({ ...a, payments: a.payments.map((x) => (x.id === p.id ? { ...x, status: 'cleared' } : x)) }, p.reversedOn || p.retDate || p.date), p);
        const base = { dealId: a.dealId, name: a.name, accountId: a.id, ref: p.ref || p.trace || '', amount: p.amount, cashOut: 0 };
        const t = p.kind === 'paydown' ? 'Paydown' : 'Payment';
        rows.push({ ...base, date: p.postedOn || p.date, type: t, memo: (p.method || 'ACH') + (p.corrects ? ' · correction' : ''), cashIn: p.amount, prin: -r2(s.prin), fin: r2(s.int), fee: r2(s.fee), status: 'cleared' });
        const rev = p.status === 'reversed';
        rows.push({ ...base, date: rev ? p.reversedOn || p.date : p.retDate || p.date, type: rev ? 'Reversal' : 'Return', memo: rev ? 'Reversed' + (p.reversedReason ? ' · ' + p.reversedReason : '') : (p.retCode || '') + ' ' + (RCODES[p.retCode] || ''),
          cashIn: -p.amount, prin: r2(s.prin), fin: -r2(s.int), fee: -r2(s.fee), status: 'cleared' });
        return;
      }
      const s = paySplit(c, p); const ret = p.status === 'returned';
      if (p.method === 'Discount') { rows.push({ date: p.date, dealId: a.dealId, name: a.name, accountId: a.id, type: 'Discount credit', memo: p.note || 'Agreed discount (no cash)', ref: p.ref || '',
        amount: p.amount, cashIn: 0, cashOut: 0, prin: 0, fin: 0, fee: 0, status: p.status }); return; }
      rows.push({ date: p.postedOn || p.date, dealId: a.dealId, name: a.name, accountId: a.id, type: p.kind === 'paydown' ? 'Paydown' : 'Payment',
        memo: (p.method || 'ACH') + (p.corrects ? ' · correction' : '') + (p.retCode ? ' · ' + p.retCode + ' ' + (RCODES[p.retCode] || '') : p.note ? ' · ' + p.note : ''), ref: p.ref || p.trace || '',
        amount: p.amount, cashIn: p.status === 'cleared' ? p.amount : 0, cashOut: 0, prin: ret ? 0 : -r2(s.prin), fin: ret ? 0 : r2(s.int), fee: ret ? 0 : r2(s.fee), status: p.status }); });
    c.fees.forEach((f) => rows.push({ date: f.date, dealId: a.dealId, name: a.name, accountId: a.id, type: 'Fee billed', memo: f.desc, ref: '', amount: f.amount,
      cashIn: 0, cashOut: 0, prin: 0, fin: 0, fee: 0, status: f.paid >= f.amount - 0.004 ? 'Paid' : 'Open' }));
  }
  return rows.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : 0));
}
// Double-entry lines. Chart-of-accounts numbers are placeholders to map to your books.
export function glLines(rows) {
  const L = []; const add = (r, acc, nm, dr0, cr0) => { const net = r2((dr0 || 0) - (cr0 || 0)), dr = net > 0 ? net : 0, cr = net < 0 ? -net : 0; if (Math.abs(dr) > 0.004 || Math.abs(cr) > 0.004) L.push([r.date, r.dealId, r.name, r.type, r.ref, acc, nm, dr ? r2(dr) : 0, cr ? r2(cr) : 0]); };
  for (const r of [...rows].reverse()) {
    if (r.type === 'Draw' && r.status === 'Funded') { add(r, '1200', 'Advances receivable', r.amount, 0); add(r, '1000', 'Cash - operating', 0, r.cashOut); add(r, '4100', 'Draw fee income', 0, r.fee); }
    if (['Payment', 'Paydown', 'Return', 'Reversal'].includes(r.type) && r.status === 'cleared') {
      add(r, '1000', 'Cash - operating', r.cashIn, 0); add(r, '1200', 'Advances receivable', 0, -r.prin); add(r, '4000', 'Finance income (interest / discount)', 0, r.fin);
      add(r, '1300', 'Fees receivable', 0, r.fee); add(r, '2200', 'Unapplied customer funds', 0, r2(r.cashIn + r.prin - r.fin - r.fee));
    }
    if (r.type === 'Fee billed') { add(r, '1300', 'Fees receivable', r.amount, 0); add(r, '4200', 'Fee income', 0, r.amount); }
  }
  return L;
}

// ---------- "All Debits" sheet (same columns as the master ACH workbook's vStack-All Debits tab) ----------
// Debit Type is "<Daily | weekday> <brand short name>-<letter>", e.g. "Daily Orange-D", "Monday Epic-M", "Thursday FntFnd-H".
export const BRAND_SHORT = { trueline: 'Trueline', orange: 'Orange', epic: 'Epic', fantastic: 'FntFnd', fundova: 'Fundova', montium: 'MontAdv', 'capital-assist': 'CapAsst', swift: 'Swift', camb: 'CambAdv' };
const DAY_LETTER = { Monday: 'M', Tuesday: 'T', Wednesday: 'W', Thursday: 'H', Friday: 'F' };
export function debitTypeOf(a) {
  const brand = BRAND_SHORT[a.brand || 'trueline'] || String(a.brand || 'Trueline');
  if (a.payFreq === 'daily') return { label: `Daily ${brand}-D`, letter: 'D' };
  const day = DAYS[a.payDay] || 'Monday';
  return { label: `${day} ${brand}-${DAY_LETTER[day] || 'D'}`, letter: DAY_LETTER[day] || 'D' };
}
export const ALL_DEBITS_HEAD = ['ID Number', 'Name', 'ABA/Routing Number', 'Account Number', 'Acc Type', 'Amount', 'ID+Suffix', 'Addend', 'Filter', 'Batch Descrip', 'Debit Type', 'Status', 'Deal Name'];
// one sheet row: a = the deal, bank = { routing, account_number, acct_type }, originator = batch code (TrlnPmt ...)
export function allDebitsRow(a, amount, bank, originator) {
  const t = debitTypeOf(a);
  return [a.dealId, a.dealId, bank.routing, bank.account_number, /sav/i.test(bank.acct_type || '') ? 'Savings' : 'Checking', r2(amount), `${a.dealId}-${t.letter}`,
    originator, originator, originator, t.label, 'Active', a.name];
}

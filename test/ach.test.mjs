import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abaOk, nextBizDay, buildNacha, matchBankRows, dailyData, journalRows, glLines, parseDate } from '../lib/ach.mjs';
import { compute } from '../lib/engine.mjs';

const S = { odfi_name: 'Test Bank', odfi_routing: '021000021', imm_origin: '1234567890', origin_name: 'Trueline Capital', company_id: '1234567890', sec: 'CCD', debit_desc: 'LOC PMT', credit_desc: 'LOC DRAW' };

test('routing number check digit', () => {
  assert.equal(abaOk('021000021'), true);
  assert.equal(abaOk('021000022'), false);
  assert.equal(abaOk('12345'), false);
});

test('next business day skips weekends', () => {
  assert.equal(nextBizDay('2026-12-18'), '2026-12-21'); // Fri -> Mon
  assert.equal(nextBizDay('2026-12-15'), '2026-12-16');
});

test('NACHA file: 94-character records, blocked by 10, balanced totals', () => {
  const f = buildNacha([
    { credit: false, routing: '021000021', account: '123456789', type: 'checking', amount: 4875, name: 'Harbor Supply', indId: 'LOC-1001' },
    { credit: false, routing: '011000015', account: '987654', type: 'savings', amount: 100.5, name: 'Acme', indId: 'LOC-1002' },
    { credit: true, routing: '021000021', account: '555', type: 'checking', amount: 28200, name: 'Harbor Supply', indId: 'LOC-1001' },
  ], '2026-12-16', S, '2026-12-15', '1430');
  const lines = f.text.trim().split('\r\n');
  assert.equal(f.bad, false);
  assert.ok(lines.every((l) => l.length === 94));
  assert.equal(lines.length % 10, 0);
  assert.equal(f.totD, 4975.5); assert.equal(f.totC, 28200); assert.equal(f.count, 3);
  assert.ok(lines[0].startsWith('101 021000021'));
  assert.equal(lines.filter((l) => l[0] === '5').length, 2);
  assert.equal(lines.find((l) => l.startsWith('627')).slice(29, 39), '0000487500');
  assert.ok(lines.some((l) => l.startsWith('637')) && lines.some((l) => l.startsWith('622')));
});

test('dates from Excel serials and US format', () => {
  assert.equal(parseDate(46371), '2026-12-15');
  assert.equal(parseDate('12/15/2026'), '2026-12-15');
  assert.equal(parseDate('2026-12-15'), '2026-12-15');
});

const acct = () => ({ id: 'a1', dealId: 'LOC-1001', name: 'Harbor', mode: 'loan', status: 'active', limit: 300000, payDay: 1, nsfFee: 35, epd: 0,
  draws: [{ id: 'd1', date: '2026-11-09', amount: 30000, rate: 0.8952, term: 36, feePct: 0.06, disbursed: true }],
  payments: [{ id: 'p1', date: '2026-11-16', amount: 1100, status: 'pending' }, { id: 'p2', date: '2026-11-23', amount: 1100, status: 'cleared' }], fees: [] });

test('bank activity rows sort into the right deal', () => {
  const a = acct();
  const rows = matchBankRows([
    ['Deal ID', 'Date', 'Amount', 'Code', 'Trace'],
    ['loc-1001', '11/17/2026', '$1,100.00', 'CLEARED', ''],
    ['LOC-1001', '11/25/2026', '1100', 'R01', ''],
    ['LOC-1001', '11/23/2026', '1100', 'CLEARED', ''],
    ['LOC-9999', '11/23/2026', '1100', 'CLEARED', ''],
    ['LOC-1001', '11/23/2026', '1100', 'XYZ', ''],
  ], [a]);
  assert.deepEqual(rows.map((x) => x.kind), ['clear', 'ret', 'dup', 'bad', 'bad']);
  assert.equal(rows[0].paymentId, 'p1');
  assert.equal(rows[1].paymentId, 'p2');
});

test('daily report: cleared, bounced, debits to initiate', () => {
  const a = acct(); a.payments = [{ id: 'p2', date: '2026-11-23', amount: 1100, status: 'cleared', clearDate: '2026-12-15' },
    { id: 'p3', date: '2026-12-07', amount: 1100, status: 'returned', retCode: 'R01', retDate: '2026-12-15' }];
  const R = dailyData([{ a }], '2026-12-15', true, { a1: { ok: true, label: 'Bank ••6789' } }, compute);
  assert.equal(R.E, '2026-12-16');
  assert.equal(R.codes.CLEARED.amt, 1100); assert.equal(R.codes.R01.amt, 1100);
  assert.ok(R.deals[0].debit > 0 && R.deals[0].past > 0 && R.deals[0].fees === 35);
});

test('journal GL lines balance', () => {
  const a = acct(); a.payments[0].status = 'cleared';
  const L = glLines(journalRows([{ a, c: compute(a, '2026-12-15') }]));
  const dr = L.reduce((s, l) => s + l[7], 0), cr = L.reduce((s, l) => s + l[8], 0);
  assert.ok(Math.abs(dr - cr) < 0.01, `${dr} vs ${cr}`);
});

const bal = (L) => { const dr = L.reduce((s, l) => s + l[7], 0), cr = L.reduce((s, l) => s + l[8], 0); return Math.abs(dr - cr) < 0.01; };

test('a payment that cleared and later bounced keeps its entry and gets an offsetting one on the return date', () => {
  const a = acct(); a.payments = [a.payments[0]]; const p = a.payments[0];
  Object.assign(p, { status: 'returned', clearDate: p.date, retDate: '2026-12-02', retCode: 'R01' });
  const rows = journalRows([{ a, c: compute(a, '2026-12-15') }]).filter((r) => r.ref === (p.ref || p.trace || '') && ['Payment', 'Return'].includes(r.type));
  const pay = rows.find((r) => r.type === 'Payment'), ret = rows.find((r) => r.type === 'Return');
  assert.equal(pay.date, p.date); assert.equal(pay.cashIn, p.amount);
  assert.equal(ret.date, '2026-12-02'); assert.equal(ret.cashIn, -p.amount);
  assert.ok(pay.prin < 0 && Math.abs(pay.prin + ret.prin) < 0.005 && Math.abs(pay.fin + ret.fin) < 0.005);
  assert.ok(bal(glLines(rows)));
  const cash = glLines(rows).filter((l) => l[5] === '1000'); assert.equal(cash.length, 2);
  assert.ok(Math.abs(cash.reduce((s, l) => s + l[7] - l[8], 0)) < 0.005, 'cash nets to zero');
});

test('a reversed payment and its correction post on the correction date', () => {
  const a = acct(); const p = a.payments[0];
  Object.assign(p, { status: 'reversed', clearDate: p.date, reversedOn: '2026-12-10', reversedReason: 'Wrong amount' });
  a.payments.push({ ...p, id: 'fix', status: 'cleared', amount: p.amount - 10, postedOn: '2026-12-10', corrects: p.id, reversedOn: undefined });
  const c = compute(a, '2026-12-15');
  assert.equal(c.alloc[p.id], undefined, 'the reversed payment is not applied');
  const rows = journalRows([{ a, c }]);
  assert.ok(rows.find((r) => r.type === 'Reversal' && r.date === '2026-12-10' && r.cashIn === -p.amount));
  assert.ok(rows.find((r) => r.type === 'Payment' && r.date === '2026-12-10' && r.memo.includes('correction')));
  assert.ok(bal(glLines(rows)));
});

import { buildNacha as bn2 } from '../lib/ach.mjs';
test('each deal goes out under its brand batch: one batch header per company', () => {
  const s = { odfi_routing: '067090590', odfi_name: 'Bank United', company_id: '9821423939', origin_name: 'Orange Advance', imm_origin: '9821423939', debit_desc: 'LOC PMT', credit_desc: 'LOC FUND', sec: 'CCD', next_trace: 1 };
  const T = { code: 'TrlnPmt', company_name: 'Trueline Capital', company_id: '1111111111', sec: 'CCD' }, O = { code: 'ORNGPMT', company_name: 'Orange Advance', company_id: '9821423939', sec: 'CCD' };
  const items = [
    { credit: false, routing: '011000015', account: '1234', type: 'checking', amount: 100, name: 'A', indId: 'LOC-1', orig: T },
    { credit: false, routing: '011000015', account: '5678', type: 'checking', amount: 50, name: 'B', indId: 'MCA-2', orig: O },
    { credit: true, routing: '011000015', account: '9999', type: 'checking', amount: 900, name: 'A', indId: 'LOC-1', orig: T }];
  const f = bn2(items, '2026-12-22', s, '2026-12-21', '1430');
  assert.equal(f.bad, false);
  const heads = f.text.split('\r\n').filter((l) => l.startsWith('5'));
  assert.equal(heads.length, 3); // Orange debits, Trueline debits, Trueline credits
  assert.ok(heads.some((l) => l.startsWith('5225Trueline Capital') && l.includes('1111111111')));
  assert.ok(heads.some((l) => l.startsWith('5220Trueline Capital')));
  assert.ok(heads.some((l) => l.startsWith('5225Orange Advance') && l.includes('9821423939')));
  assert.equal(f.totD, 150); assert.equal(f.totC, 900);
});

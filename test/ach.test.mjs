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

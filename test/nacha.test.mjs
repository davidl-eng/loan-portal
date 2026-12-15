import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFile, readFile, parseDebitSheet, sheetBatches } from '../lib/nacha.mjs';

const FILE = { odfiRouting: '021000021', immOrigin: '1999999999', odfiName: 'Test Bank', originName: 'Test Funder', refCode: '00000000', fileDate: '2026-12-15', hhmm: '0005', effective: '2026-12-15', addenda: true, startSeq: 500 };
const sheet = [
  ['ID Number', 'Name', 'ABA/Routing Number', 'Account Number', 'Acc Type', 'Amount', 'ID+Suffix (Autofill)', 'Addenda', 'Filter', 'Batch Descrip', 'Debit Type', 'Status'],
  ['100-ABC', '100-ABC', '021000021', '12345', 'Checking', 900, '100-ABC-D', 'BbbPmt', 'BbbPmt', 'BbbPmt', 'Daily B-D', 'Active'],
  ['101-DEF', '101-DEF', '011000015', '99887766', 'Savings', 250.5, '101-DEF-T', 'AaaPmt', 'AaaPmt', 'AaaPmt', 'Tuesday A-T', 'Active'],
  ['102-GHI', '102-GHI', '011000015', '555', 'Checking', 75, '102-GHI-D', 'AaaPmt', 'AaaPmt', 'AaaPmt', 'Daily A-D', 'Frozen'],
  ['103-JKL', '999-XYZ', '011000016', '555', 'Checking', 10, '103-JKL-D', 'AaaPmt', 'AaaPmt', 'AaaPmt', 'Daily A-D', 'Active'],
];
const ORIG = { AaaPmt: { companyName: 'Aaa Advance', companyId: '2999999999' }, BbbPmt: { companyName: 'Bbb Funding', companyId: '3999999999' } };

test('daily debit sheet -> one batch per description, frozen and bad rows left out', () => {
  const P = parseDebitSheet(sheet);
  assert.equal(P.rows.length, 4);
  assert.match(P.rows[3].warn.join(), /check digit/);
  assert.match(P.rows[3].warn.join(), /doesn't match ID/);
  const { batches } = sheetBatches(P.rows, ORIG);
  assert.deepEqual(batches.map((b) => [b.desc, b.entries.length]), [['AaaPmt', 1], ['BbbPmt', 1]]);
});

test('bank layout: addenda records, running trace numbers, control totals', () => {
  const { batches } = sheetBatches(parseDebitSheet(sheet).rows, ORIG);
  const f = buildFile(FILE, batches);
  assert.equal(f.bad, false);
  assert.equal(f.lines.length % 10, 0);
  assert.ok(f.text.endsWith('\r\n'));
  assert.equal(f.lines[0], '101 0210000211999999999' + '2612150005A094101' + 'Test Bank'.padEnd(23) + 'Test Funder'.padEnd(23) + '00000000');
  const e = f.lines.find((l) => l.startsWith('637'));
  assert.equal(e.slice(29, 39), '0000025050'); assert.equal(e[78], '1'); assert.equal(e.slice(79), '021000020000500');
  assert.equal(f.lines[f.lines.indexOf(e) + 1], '705' + 'AaaPmt'.padEnd(80) + '0001' + '0000500');
  assert.equal(f.nextSeq, 502);
  const R = readFile(f.text);
  assert.deepEqual(R.control, { batches: 2, blocks: 1, entryAddenda: 4, hash: (1100001 + 2100002) % 1e10, debit: 1150.5, credit: 0 });
  assert.deepEqual(R.batches.map((b) => [b.desc, b.count, b.total]), [['AaaPmt', 1, 250.5], ['BbbPmt', 1, 900]]);
});

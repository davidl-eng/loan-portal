import test from 'node:test';
import assert from 'node:assert/strict';
import { allDebitsRow, debitTypeOf, ALL_DEBITS_HEAD } from '../lib/ach.mjs';
import { parseDebitSheet, sheetBatches } from '../lib/nacha.mjs';

test('Debit Type labels match the master workbook', () => {
  assert.equal(debitTypeOf({ brand: 'orange', payFreq: 'daily' }).label, 'Daily Orange-D');
  assert.equal(debitTypeOf({ brand: 'fantastic', payFreq: 'weekly', payDay: 4 }).label, 'Thursday FntFnd-H');
  assert.equal(debitTypeOf({ brand: 'capital-assist', payFreq: 'weekly', payDay: 1 }).label, 'Monday CapAsst-M');
  assert.equal(debitTypeOf({ brand: 'trueline', payFreq: 'weekly', payDay: 5 }).label, 'Friday Trueline-F');
});

test('the All Debits sheet reads back into the Daily ACH file tool as one batch per Batch Descrip', () => {
  const a = { dealId: 'MCA-1004', name: 'Lakeside Diner', brand: 'trueline', payFreq: 'daily' };
  const row = allDebitsRow(a, 500, { routing: '021000021', account_number: '123456789', acct_type: 'checking' }, 'TrlnPmt');
  assert.deepEqual(row.slice(5, 13), [500, 'MCA-1004-D', 'TrlnPmt', 'TrlnPmt', 'TrlnPmt', 'Daily Trueline-D', 'Active', 'Lakeside Diner']);
  const { rows } = parseDebitSheet([ALL_DEBITS_HEAD, row]);
  assert.equal(rows[0].warn.length, 0); assert.equal(rows[0].desc, 'TrlnPmt'); assert.equal(rows[0].debitType, 'Daily Trueline-D'); assert.equal(rows[0].indId, 'MCA-1004-D');
  const { batches } = sheetBatches(rows, { TrlnPmt: { code: 'TrlnPmt' } });
  assert.equal(batches.length, 1); assert.equal(batches[0].entries[0].amount, 500);
});

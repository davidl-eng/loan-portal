import test from 'node:test';
import assert from 'node:assert/strict';
import { readStatement, isStatement, averageRevenue } from '../lib/stmtparse.mjs';
import { readCheck } from '../lib/checkparse.mjs';

// Summary blocks in common bank layouts (made-up figures).
test('reads total deposits and the month from common statement layouts', () => {
  const wf = ['Account summary', 'Beginning balance on November 1, 2026                 $21,550.29     # of deposits/credits: 17',
    'Deposits and other credits                              90,479.00     # of withdrawals/debits: 171', 'Ending balance on November 30, 2026   $6,862.33'];
  assert.ok(isStatement(wf.join('\n')));
  assert.deepEqual(readStatement(wf), { month: '2026-11', deposits: 90479, label: 'Deposits and other credits' });
  const community = ['Statement of Account', 'October 01, 2026 thru November 01, 2026', 'Previous Balance    3,500.57    Days In The Statement Period  32',
    '14 Deposits/Credits    95,653.25    Average Ledger   1,931.96', '160 Checks/Debits   95,853.82'];
  assert.deepEqual(readStatement(community), { month: '2026-10', deposits: 95653.25, label: 'Deposits/Credits' });
  const chase = ['October 31, 2026 through November 30, 2026', 'CHECKING SUMMARY', 'Beginning Balance     $517.75', 'Deposits and Additions    11    6,522.24', 'Ending Balance  37  $1,085.99'];
  assert.equal(readStatement(chase).deposits, 6522.24); assert.equal(readStatement(chase).month, '2026-11');
  const ent = ['Last statement: October 31, 2026', 'This statement: November 30, 2026', 'Beginning balance   $13,525.48', 'Total additions   32,846.07', 'Ending balance  $7,998.58'];
  assert.deepEqual(readStatement(ent), { month: '2026-11', deposits: 32846.07, label: 'Total additions' });
  const table = ['September 01, 2026 through', 'September 30, 2026', 'Account Summary - SIMPLE BUSINESS CKG',
    'BEGINNING BALANCE AS   NUMBER OF   DEPOSIT   NUMBER OF   WITHDRAWAL   SERVICE   ENDING BALANCE AS OF', 'OF AUGUST 31, 2026   DEPOSITS   AMOUNT   WITHDRAWALS   AMOUNT   CHARGES   SEPTEMBER 30, 2026',
    '$3,738.75   54   $84,524.27   96   $78,161.54   $0.00   $10,101.48'];
  assert.deepEqual(readStatement(table), { month: '2026-09', deposits: 84524.27, label: 'DEPOSIT (summary table)' });
  assert.equal(readStatement(['Beginning balance $5.00', 'Ending balance $6.00'], 'LA Sep2201.pdf'), null);
});

test('averages by month, adds two accounts in one month, leaves out month-to-date', () => {
  const r = averageRevenue([{ month: '2026-09', deposits: 90000 }, { month: '2026-10', deposits: 60000 }, { month: '2026-10', deposits: 20000 }, { month: '2026-12', deposits: 5000, mtd: true }]);
  assert.deepEqual(r, { average: 85000, months: 2 });
  assert.equal(averageRevenue([]), null);
});

test('reads routing and account from a check MICR line', () => {
  const c = readCheck(['SAMPLE LOGISTICS LLC   First Sample Bank', 'PAY TO THE ORDER OF', '⑈001234⑈ ⑆021000021⑆ 4400123456789⑈']);
  assert.deepEqual(c, { routing: '021000021', account: '4400123456789', bank: 'First Sample Bank' });
  assert.equal(readCheck(['no numbers here']), null);
});

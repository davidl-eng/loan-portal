import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRemittance, parseReturns, buildImport, importCsv, bounceEmailRows, splitId, parseManual, bizAdd } from '../lib/bankreports.mjs';

// Synthetic reports in the bank's layout (made-up names and numbers).
const remit = `ORANGE ADVANCE LLC  ACH Remittance Advice Detail Report  12/14/2026 6:05 AM
RECEIVER INFORMATION
Receiver Name: 1001-ABC                          Originator Name: Orange Advance
DFI Account Number: 000123456789                 Company ID: 1234567890
Receiving DFI ID: 02100002                       Originating DFI: 01234567
ID Number: 1001-ABC-D                            Company Descriptive Date:
Settlement Date: December 14, 2026               Effective Entry Date: December 14, 2026
Transaction Type: 27                             Transaction Description: Debit
Amount: $1,250.50                                Company Name/ID#: Orange Advance
Entry Description: OrngPmt                       Addenda Rec. Count: 1
SEC Code: CCD                                    ACH Trace Number: 012345670000001
RECEIVER INFORMATION
Receiver Name: 2002-XYZ2                         Originator Name: Epic Advance
DFI Account Number: 9876543210                   Company ID: 1234567891
ID Number: 3003-QQQ-D                            Company Descriptive Date:
Settlement Date: December 14, 2026               Effective Entry Date: December 14, 2026
Amount: $300.00                                  Company Name/ID#: Epic Advance
Entry Description: EpicPmt                       ACH Trace Number: 012345670000002
`;
const rets = `ORANGE ADVANCE LLC  ACH Return Item Report  12/14/2026 6:10 AM
ORIGINATOR OF ORIGINAL ENTRY
Company Name: Epic Advance
Company Entry Description: 4540
Original ABA: 021000021
Receiver Account Number: 55554444
Individual ID Number: 4004-DEF6-W
Receiving Company Name: 4004-DEF6
Amount: $900.00
Effective Entry Date: December 10, 2026
Return Reason Code: R01
Return Reason Code Description: INSUFFICIENT FUNDS
Return Settlement Date: December 14, 2026
*** END OF REPORT ***
`;

test('reads both bank reports and keeps only the last 4 of accounts', () => {
  const R = parseRemittance(remit), B = parseReturns(rets);
  assert.equal(R.date, '2026-12-14'); assert.equal(R.items.length, 2);
  assert.equal(R.items[0].amount, 1250.5); assert.equal(R.items[0].acct, '6789'); assert.equal(R.items[0].effective, '2026-12-14');
  assert.equal(B.items[0].code, 'R01'); assert.equal(B.items[0].acct, '4444'); assert.equal(B.items[0].effective, '2026-12-10');
  assert.ok(!JSON.stringify([R, B]).includes('123456789'));
});

test('builds the Debit Import rows and bounce email', () => {
  const rows = buildImport(parseRemittance(remit), parseReturns(rets), { '1001-ABC': { name: 'Alpha Co', funder: 'Orange Advance' } });
  const csv = importCsv(rows).trim().split('\n');
  assert.equal(csv[0], 'collector,Date,merchant_number,merchant_name,amount,description,type');
  assert.equal(csv[1], 'ACH6,12/14/2026,4004,4004-DEF6,-$900.00,R01-Insufficient Funds-BU Epic (Pmt Date: 12/10/26),Upload');
  assert.equal(csv[2], 'ACH1,12/14/2026,1001,Alpha Co,"$1,250.50",ACH-BU Orange,Upload');
  // the receiver name wins over a mistyped ID number, and the row is flagged
  assert.match(csv[3], /^ACH2,12\/14\/2026,2002,/); assert.ok(rows[2].flag);
  const e = bounceEmailRows(rows);
  assert.deepEqual([e[0].amount, e[0].code, e[0].account, e[0].debitType], [900, 'R01-INSUFFICIENT FUNDS', '*** 4444', 'Wkly Wed']);
});

test('helpers', () => {
  assert.deepEqual(splitId('2632-NER8-D'), { code: '2632-NER8', merchant: '2632', collector: 'ACH8', type: 'Daily' });
  const m = parseManual('ACH1,12/14/2026,3562,"Mundo, LLC",$180.00,ACH-BU FantFnd,Upload\nbad line');
  assert.equal(m.rows[0].name, 'Mundo, LLC'); assert.equal(m.rows[0].amount, 180); assert.deepEqual(m.bad, [2]);
  assert.equal(bizAdd('2026-12-11', 2), '2026-12-15');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { isDemoDeal, sampleBank } from '../lib/plaidsample.mjs';

test('sample bank data is only for demo deals', () => {
  assert.equal(isDemoDeal({ dealId: 'LOC-1003', name: 'HESTER DIVERSIFIED INVESTMENTS LLC' }), false);
  assert.equal(isDemoDeal({ dealId: 'LOC-1001', name: 'Jordans sports management group' }), true);
  assert.equal(isDemoDeal({ dealId: 'MCA-2000', name: 'Demo – New Cafe' }), true);
});

test('sample is stable, adds up, and tells each deal its story', () => {
  const a = { dealId: 'LOC-1001', name: 'x', payFreq: 'weekly', draws: [{}], payments: [{ id: 'p', date: '2026-12-07', amount: 2400, status: 'returned', retCode: 'R01', retDate: '2026-12-09', method: 'ACH' }] };
  const b1 = sampleBank(a, { weeklyNow: 2400 }, '2026-12-20'), b2 = sampleBank(a, { weeklyNow: 2400 }, '2026-12-20');
  assert.deepEqual(b1.series, b2.series);
  assert.equal(b1.series.length, 90);
  assert.equal(b1.current, b1.series.at(-1).bal);
  assert.equal(b1.recent[0].bal !== undefined, true);
  assert.equal(b1.nsf90, 1);
  assert.ok(b1.others.length === 1 && b1.flags.some((f) => /New lender debit/.test(f)));
  const healthy = sampleBank({ dealId: 'MCA-1006', name: 'Demo', payFreq: 'daily', draws: [{ payAmt: 46 }], payments: [] }, { weeklyNow: 46 }, '2026-12-20');
  assert.equal(healthy.others.length, 0); assert.equal(healthy.negDays30, 0);
});

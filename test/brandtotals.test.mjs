import test from 'node:test';
import assert from 'node:assert/strict';
import { brandTotals, splitDebitType } from '../lib/nacha.mjs';

test('All Totals: per brand by Daily / weekday / next day, and weekday batch totals', () => {
  assert.deepEqual(splitDebitType('Thursday FntFnd-H'), { when: 'Thursday', brand: 'FntFnd' });
  assert.deepEqual(splitDebitType('Next Day Epic-N'), { when: 'Next Day', brand: 'Epic' });
  const T = brandTotals([
    { debitType: 'Daily Orange-D', amount: 100, active: true }, { debitType: 'Daily Orange-D', amount: 50, active: true },
    { debitType: 'Monday Orange-M', amount: 1000, active: true }, { debitType: 'Tuesday Epic-T', amount: 500, active: true },
    { debitType: 'Daily Epic-D', amount: 25, active: false }]);
  assert.deepEqual(T.brands, ['Orange', 'Epic']);
  assert.deepEqual(T.cell.Orange.Daily, { n: 2, amt: 150 });
  assert.equal(T.batch.Orange.Monday, 1150); assert.equal(T.batch.Orange.Tuesday, 150); assert.equal(T.batch.Epic.Tuesday, 500);
});

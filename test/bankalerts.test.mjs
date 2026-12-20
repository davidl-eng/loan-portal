import test from 'node:test';
import assert from 'node:assert/strict';
import { bankAlerts, mergeRules } from '../lib/bankalerts.mjs';
import { sampleBank } from '../lib/plaidsample.mjs';

const deal = (id) => ({ dealId: id, name: 'x', draws: [{ payAmt: 1000 }], payments: [], payFreq: 'weekly' });
const T = '2026-12-20';
const rules = (al) => al.map((x) => x.rule);

test('stacking deals: new lender debit and its funding deposit are high alerts', () => {
  const al = bankAlerts(sampleBank(deal('MCA-1005'), { weeklyNow: 1000 }, T), undefined, T);
  assert.ok(rules(al).includes('newLender') && rules(al).includes('newFunding'));
  assert.equal(al.find((x) => x.rule === 'newLender').level, 'high');
  assert.match(al.find((x) => x.rule === 'newLender').title, /QUICKBIZ ADVANCE/);
});

test('struggling deal: deposit drop, low balance and negative days', () => {
  const r = rules(bankAlerts(sampleBank(deal('LOC-1001'), { weeklyNow: 1000 }, T), undefined, T));
  for (const k of ['revenueDrop', 'lowBalance', 'negDays']) assert.ok(r.includes(k), k);
});

test('healthy deal has no alerts; funding deposits are not counted as revenue', () => {
  assert.deepEqual(bankAlerts(sampleBank(deal('MCA-1006'), { weeklyNow: 1000 }, T), undefined, T), []);
});

test('options turn alerts off and change thresholds', () => {
  const b = sampleBank(deal('LOC-1001'), { weeklyNow: 1000 }, T);
  const off = bankAlerts(b, { newLender: { on: false }, newFunding: { on: false } }, T);
  assert.ok(!rules(off).includes('newLender') && !rules(off).includes('newFunding'));
  assert.ok(!rules(bankAlerts(b, { negDays: { days: 99 } }, T)).includes('negDays'));
  assert.equal(mergeRules({ lowBalance: { amount: 900 } }).lowBalance.on, true);
});

test('real-bank names: a lender debit and a loan deposit are found without sample marks', () => {
  const series = Array.from({ length: 90 }, (_, i) => ({ date: new Date(Date.UTC(2026, 8, 22 + i)).toISOString().slice(0, 10), bal: 20000 }));
  const all = [{ date: '2026-12-10', name: 'ONDECK CAPITAL FUNDING', amount: 40000 }, { date: '2026-12-11', name: 'ACH DEBIT ONDECK CAPITAL', amount: -300 }, { date: '2026-12-14', name: 'ACH DEBIT ONDECK CAPITAL', amount: -300 }];
  const r = rules(bankAlerts({ all, series, ourWeek: 0, refreshed: T }, undefined, T));
  assert.ok(r.includes('newLender') && r.includes('newFunding'));
});

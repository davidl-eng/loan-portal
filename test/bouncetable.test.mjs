import test from 'node:test';
import assert from 'node:assert/strict';
import { bounceTable, codeColor } from '../lib/bankreports.mjs';
test('bounce table: underwriter layout, sorted by funder then name, colours and bold notes', () => {
  const rows = [
    { returnDate: '2026-12-17', name: 'Zeta LLC', funder: 'Fantastic Funding-DK', amount: 300, effective: '2026-12-15', code: 'R01-INSUFFICIENT FUNDS', account: '*** 1111', company: 'Fantastic Fundin', debitType: 'Daily', note: '' },
    { returnDate: '2026-12-17', name: 'Alpha Co', funder: 'Epic Advance LLC', amount: 1250, effective: '2026-12-15', code: 'R08-PAYMENT STOPPED', account: '*** 2222', company: 'Epic Advance', debitType: 'Daily', note: 'Paused on 12/16' },
  ];
  const t = bounceTable(rows);
  assert.deepEqual(t.rows.map((r) => r.name), ['Alpha Co', 'Zeta LLC']);
  assert.ok(!t.html.includes('ID Number'));
  assert.ok(t.html.includes('font-weight:bold') && t.html.includes(codeColor('R08')));
  assert.equal(codeColor('R01-INSUFFICIENT FUNDS'), '#e8412c');
  assert.match(t.text.split('\n')[1], /^12\/17\/2026\tAlpha Co\tEpic Advance LLC\t\$1,250\.00/);
});

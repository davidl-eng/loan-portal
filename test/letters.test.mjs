import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { letterBody, buildLetter } from '../lib/letters.mjs';
import { buildBrandContract, BRAND_FORMS } from '../lib/brandcontracts.mjs';
import { contractData } from '../lib/contracts.mjs';

const b = { code: 'orange', name: 'Orange Advance', legal_name: 'Orange Advance LLC', letter_address: '101 Chase Ave', support_email: 'x@example.com' };

test('zero balance letter says $0.00 between the brand and the merchant', () => {
  const t = letterBody('zbl', b, { merchant: 'ACME LLC', date: '2026-12-21', agreementDate: '2026-06-01' });
  assert.match(t.re, /Zero Balance Letter for: ACME LLC/);
  assert.match(t.paras[0], /remaining balance is \$0\.00 .* between Orange Advance LLC and ACME LLC dated June 1, 2026/);
});

test('early payoff addendum lists each payoff option', () => {
  const t = letterBody('epo', b, { merchant: 'ACME LLC', short: 'OA', price: 50000, rtr: 70000, pct: 12, pay: 2333.33, tiers: [{ amount: 55000, days: 30 }, { amount: 60000, days: 60 }, { amount: 0, days: 90 }] });
  assert.match(t.paras[0], /"Purchase Price" of \$50,000\.00 .* \$70,000\.00 .* 12% .* \$2,333\.33/);
  assert.equal(t.paras.filter((p) => /^\d\) If the merchant pays/.test(p)).length, 2);
});

test('payoff letter states the amount and good-through date', async () => {
  const t = letterBody('payoff', b, { merchant: 'ACME LLC', date: '2026-12-21', amount: 41250.5, goodThrough: '2026-12-28' });
  assert.match(t.paras[0], /\$41,250\.50/); assert.match(t.paras[1], /December 28, 2026/);
  const bytes = await buildLetter('payoff', b, { merchant: 'ACME LLC', date: '2026-12-21', amount: 1, goodThrough: '2026-12-28' }, null);
  assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
});

test('brand forms fill, never use SSN boxes, and record where each signer signs', async () => {
  const blank = await PDFDocument.create(); for (let i = 0; i < 22; i++) blank.addPage([612, 792]);
  const tpl = await blank.save();
  const a = { dealId: 'MCA-1', name: 'ACME', legalName: 'ACME LLC', state: 'NJ', payFreq: 'weekly', payDay: 3, owners: [], crossEntities: [], draws: [{ id: 'd', date: '2026-12-21', amount: 10000, factor: 1.4, payAmt: 500, feePct: 0.05 }] };
  for (const brand of Object.keys(BRAND_FORMS)) {
    assert.ok(!BRAND_FORMS[brand].widgets.some((w) => w.v !== undefined), `${brand} template map holds no values`);
    const D = contractData(a, { kind: brand, drawId: 'd', date: '2026-12-21', signers: [{ name: 'Pat Doe', title: 'Owner' }], terms: {} });
    const r = await buildBrandContract(tpl, brand, D);
    assert.ok(r.signMap.sig[0].length > 0, `${brand} has signature spots`);
    assert.equal(r.signMap.sig[1].length, 0, 'no second-signer spots without a second signer');
  }
});

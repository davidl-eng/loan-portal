import test from 'node:test';
import assert from 'node:assert/strict';
import { drawConfirmation, drawTerms } from '../lib/drawconfirm.mjs';

const base = { name: 'Sample Co', legalName: 'Sample Holdings, LLC', agreementDate: '2026-11-04', payFreq: 'weekly', payDay: 1,
  defRate: 0.8952, defTerm: 36, drawFeePct: 0.06, origPct: 0, limit: 300000, nsfFee: 35, monthlyRevenue: null, draws: [{ factor: 0 }] };

test('MCA-worded draw confirmation matches the form: $100k at 36 weeks is x1.35, $3,749.99 a week, $94,000 net', () => {
  const d = drawConfirmation({ ...base, mode: 'mca' }, { weeklyNow: 4837.49 }, { amount: 100000, today: '2026-11-10', name: 'Pat Sample', title: 'Member' });
  assert.equal(d.kind, 'mca'); assert.equal(d.number, '0002');
  assert.match(d.intro, /Master Trueline Capital Purchase Agreement dated November 4, 2026/);
  assert.match(d.intro, /SAMPLE HOLDINGS, LLC/);
  const rows = Object.fromEntries(d.parts.flatMap((p) => p.rows));
  assert.equal(rows['Factor Rate'], 'x1.35');
  assert.equal(rows['New Pro-Rata Debit for This Draw'], '$3,749.99 per Payment Frequency');
  assert.equal(rows['Net Amount Funded to Merchant’s Account'], '$94,000.00');
  assert.equal(rows['Less: Fees per Appendix A (if any)'], '$6,000.00');
  assert.equal(rows['Requested By (Authorized Representative)'], 'PAT SAMPLE');
  assert.equal(rows['New Total Remittance (One Unified Debit — All Open Draws)'], '$8,587.48 per Payment Frequency');
  assert.equal(d.ack.length, 7);
});

test('loan-worded deals get the loan agreement Exhibit A with finance charge, payments and maturity', () => {
  const d = drawConfirmation({ ...base, mode: 'loan' }, { weeklyNow: 0 }, { amount: 100000, today: '2026-12-23', name: 'A Person' });
  assert.equal(d.kind, 'loan');
  const rows = Object.fromEntries(d.parts.flatMap((p) => p.rows));
  assert.equal(rows['Number of Payments'], '36');
  assert.equal(rows['Payment Amount'], '$3,749.99');
  assert.equal(rows['Contracted Repayment Amount'], '$134,999.64');
  assert.equal(rows['Contracted Finance Charge (Interest Amount)'], '$34,999.64');
  assert.equal(rows['Funding Date'], '12/24/2026');
  assert.equal(rows['First Payment Date'], '12/28/2026');
  assert.equal(rows['Maturity Date'], '08/30/2027');
});

test('factor-priced deals with no default rate use the last draw factor', () => {
  const t = drawTerms({ ...base, mode: 'mca', defRate: 0, defTerm: 140, payFreq: 'daily', drawFeePct: 0.03, draws: [{ factor: 1.4 }] }, 50000, '2026-12-23');
  assert.equal(t.factor, 1.4); assert.equal(t.pay, 500); assert.equal(t.net, 48500);
});

test('terms set by underwriting for new money override the deal defaults', () => {
  const d = drawConfirmation({ ...base, mode: 'mca' }, { weeklyNow: 1000 }, { amount: 50000, today: '2026-12-23', over: { factor: 1.3, n: 26, feePct: 0.04 } });
  const rows = Object.fromEntries(d.parts.flatMap((p) => p.rows));
  assert.equal(rows['Factor Rate'], 'x1.30');
  assert.equal(rows['Purchased Amount for This Draw (Payback)'], '$65,000.00');
  assert.equal(rows['New Pro-Rata Debit for This Draw'], '$2,500.00 per Payment Frequency');
  assert.equal(rows['Less: Fees per Appendix A (if any)'], '$2,000.00');
  assert.equal(d.total, 3500);
});

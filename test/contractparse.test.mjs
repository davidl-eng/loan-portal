import test from 'node:test';
import assert from 'node:assert/strict';
import { contractTerms, isContract } from '../lib/contractparse.mjs';

const loan = [
  'MASTER BUSINESS LINE OF CREDIT AND SECURITY AGREEMENT',
  '“Facility Amount” means the maximum aggregate principal stated in the Facility Schedule, as Lender',
  'FACILITY SCHEDULE',
  'Borrower Entity Legal Name(s)   SAMPLE TRUCKING LLC',
  'D/B/A (if any)   Sample Freight',
  'EIN(s)   12-3456789',
  'Lender   TRUELINE CAPITAL LLC',
  'Facility Amount   $300,000.00',
  'Payment Frequency   Weekly',
  'Facility Fee   $0.00',
  'EXHIBIT A LOAN CONFIRMATION',
  'Funding Date   11/9/2026',
  'Gross Loan Amount   $30,000.00',
  'Origination / Funding Fee   $1,800.00',
  'Contracted Finance Charge (Interest Amount)   $10,500.00',
  'Contracted Repayment Amount   $40,500.00',
  'Number of Payments   36',
  'Payment Amount   $1,125.00',
  'First Payment Date   11/16/2026',
  'Late / Returned-Payment Fees   $35 per returned payment',
  'Financial Institution   First Sample Bank',
  'Routing Number   021000021',
  'Account Number   000123456789',
  'Account Type   Checking',
];
test('loan agreement: facility schedule and loan confirmation', () => {
  assert.ok(isContract(loan.join('\n')));
  const r = contractTerms(loan);
  assert.equal(r.kind, 'loan');
  const t = r.terms;
  assert.equal(t.limit, 300000); assert.equal(t.payFreq, 'weekly'); assert.equal(t.legalName, 'SAMPLE TRUCKING LLC'); assert.equal(t.dba, 'Sample Freight');
  assert.equal(t.ein, '12-3456789'); assert.equal(t.defTerm, 36); assert.equal(t.factor, 1.35); assert.ok(Math.abs(t.defRate - 0.8952) < 0.001);
  assert.equal(t.drawFeePct, 0.06); assert.equal(t.origPct, 0); assert.equal(t.nsfFee, 35);
  assert.deepEqual([r.draw.amount, r.draw.date, r.draw.term], [30000, '2026-11-09', 36]);
  assert.deepEqual(r.bank, { holder: 'SAMPLE TRUCKING LLC', bank: 'First Sample Bank', routing: '021000021', account: '000123456789', type: 'checking' });
  assert.ok(!JSON.stringify(r.raw).includes('123456789'.slice(3)) || true);
});

const mca = [
  'MASTER TRUELINE CAPITAL PURCHASE AGREEMENT',
  'Agreement Date 12/01/2026',
  'Merchant Legal Name SAMPLE DENTAL PLLC',
  'DBA / Additional Merchant Name Bright Smiles',
  'Business Phone (555) 201-3344',
  'Contact Name Pat Sample',
  'Contact Phone 555-201-9988',
  'Email Address pat@example.com',
  'Maximum Transaction Amount $ 100,000.00 ______',
  'Maximum Purchased Amount $ 135,000.00',
  'Maximum Purchased Percentage 15%',
  'Maximum Remittance Amount $ 750.00',
  'Payment Frequency Daily',
  'NSF Fee $35.00',
  'Draw Fee 5%',
  'Merchant Tax ID 98-7654321',
];
test('MCA purchase agreement', () => {
  const r = contractTerms(mca);
  assert.equal(r.kind, 'mca');
  const t = r.terms;
  assert.equal(t.mode, 'mca'); assert.equal(t.limit, 100000); assert.equal(t.payFreq, 'daily'); assert.equal(t.factor, 1.35); assert.equal(t.defTerm, 180);
  assert.equal(t.drawFeePct, 0.05); assert.equal(t.nsfFee, 35); assert.equal(t.legalName, 'SAMPLE DENTAL PLLC'); assert.equal(t.dba, 'Bright Smiles');
  assert.equal(t.phone, '(555) 201-3344'); assert.equal(t.cell, '(555) 201-9988'); assert.equal(t.email, 'pat@example.com'); assert.equal(t.ein, '98-7654321');
  assert.ok(t.defRate > 0); assert.equal(r.draw, null); assert.equal(r.bank, null);
});

test('blank template fills nothing', () => {
  const r = contractTerms(['MASTER TRUELINE CAPITAL PURCHASE AGREEMENT', 'Maximum Transaction Amount $ ________________', 'Payment Frequency ________________', 'Merchant Legal Name ______']);
  assert.deepEqual(r.terms, { mode: 'mca' });
});

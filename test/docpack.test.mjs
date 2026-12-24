// Document making vs the contracts team's 10 sample deals (CRM doc package, examples/contracts).
// The expected results are kept in test/fixtures/docpack. Set DOCPACK_DIR to the package folder to also compare the
// filled disclosures (Word) with the contracts team's sample files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { documentSet } from '../lib/docpack/core.mjs';
import { disclosureValues, mergeDocx, docText } from '../lib/docpack/disclosure.mjs';

const DIR = process.env.DOCPACK_DIR;
const EX = path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures', 'docpack');
const examples = fs.existsSync(EX) ? fs.readdirSync(EX).sort() : [];

// The sample merchant, as a deal record would hold it; city/state/zip vary per example.
export function inputFor(e) {
  const r = e.request_as_read, cf = e.contract_fields;
  const city = cf['BUSINESS CITY'] || cf.City || cf['SELLER 1 CITY'] || (cf['City State'] || '').replace(/ [A-Z]{2}$/, '');
  const state = r.merchant_state, zip = cf['BUSINESS ZIP'] || cf.Zip || cf['SELLER 1 ZIP'] || cf['Zip Code'];
  const brand = { california: 'orange' }[e.form] || e.form;
  const daily = r.frequency === 'DAILY' || r.term_unit === 'days';
  return {
    brand, date: e.docs_date, price: r.purchase_price, factor: r.factor, n: r.term_count, freq: daily ? 'daily' : 'weekly', weekday: r.weekday,
    feePct: r.uw_fee_pct ?? null, prior: r.prior_balance || 0, avgRevenue: r.avg_monthly_revenue || null, roundUp: brand === 'epic',
    brokerComp: r.broker_comp_pct ? (r.purchase_price * r.broker_comp_pct) / 100 : 0, epo: (r.epo || []).map((t) => ({ days: t.days, factor: t.factor, discountPct: t.discount_pct })),
    business: { legal: 'Sample Merchant LLC', ein: '00-0000000', entityType: 'LLC', street: '100 Example Street Suite 5', city, state, zip, phone: '555-555-0100', email: 'owner@example.com' },
    owners: [{ name: 'Jane Quinn Sample', address: `10 Home Road, ${city}, ${state} ${zip}`, ssn: '000-00-0001', phone: '555-555-0101', email: 'owner@example.com' },
      { name: 'John Sample', address: `12 Home Road, ${city}, ${state} ${zip}`, ssn: '000-00-0002', phone: '555-555-0102', email: 'second@example.com' }],
    banks: [{ bank: 'Sample Bank', routing: '011000015', account: '000123456789' }],
    entities: (r.entity_guarantors || []).map((g) => ({ name: g.name, address: g.address })),
  };
}

if (!process.env.DOCPACK_NO_TESTS) for (const ex of examples) test(`sample deal: ${ex}`, () => {
  const e = JSON.parse(fs.readFileSync(path.join(EX, ex, 'expected.json'), 'utf8'));
  const out = documentSet(inputFor(e));
  assert.equal(out.form === 'fantastic_loan' || out.form === 'fantastic_rpa' ? 'fantastic' : out.form, e.form, 'form');
  const m = out.deal;
  for (const [k, v] of Object.entries(e.deal_math)) assert.equal(m[k], v, `deal_math.${k}`);
  for (const [k, v] of Object.entries(e.contract_fields)) assert.equal(out.contract[k] ?? '', v, `box "${k}"`);
  const names = out.docs.map((d) => d.name).sort();
  assert.deepEqual(names, [...e.files_made].sort(), 'files made');
});

if (!process.env.DOCPACK_NO_TESTS && DIR) for (const ex of examples) test(`sample disclosure: ${ex}`, () => {
  const e = JSON.parse(fs.readFileSync(path.join(EX, ex, 'expected.json'), 'utf8'));
  for (const d of documentSet(inputFor(e)).docs.filter((x) => x.kind === 'disclosure')) {
    const { deal, f, apr, brand, state } = d.values;
    const r = mergeDocx(fs.readFileSync(path.join(DIR, 'templates', d.template)), disclosureValues(deal, f, apr, brand, null), { brand, state });
    assert.deepEqual(r.missing, []);
    assert.deepEqual(docText(r.bytes), docText(fs.readFileSync(path.join(DIR, 'examples', 'contracts', ex, d.name))));
  }
});

test('net X that does not add up keeps price and fee, prints the stated net, and says so', () => {
  const e = JSON.parse(fs.readFileSync(path.join(EX, examples[0], 'expected.json'), 'utf8'));
  const out = documentSet({ ...inputFor(e), statedNet: 40000 });
  assert.equal(out.contract['NET AMOUNT'], '40,000.00'); assert.equal(out.contract.FEES, '2,700.00');
  assert.ok(out.notes.some((n) => /doesn't add up/.test(n)));
});

test('bi-weekly prints WEEKLY and tells underwriting; second bank adds an ACH page note', () => {
  const e = JSON.parse(fs.readFileSync(path.join(EX, examples[0], 'expected.json'), 'utf8'));
  const i = inputFor(e); i.freq = 'biweekly'; i.banks.push({ bank: 'Other', routing: '021000021', account: '1' });
  const out = documentSet(i);
  assert.equal(out.contract.Dropdown12, 'WEEKLY');
  assert.ok(out.notes.some((n) => /Underwriting must check/.test(n)));
  assert.equal(out.deal.otherBanks.length, 1);
});

test('Epic early payoff with other days stops unless the maker overrides', () => {
  const e = JSON.parse(fs.readFileSync(path.join(EX, examples.find((x) => x.startsWith('07')), 'expected.json'), 'utf8'));
  const i = { ...inputFor(e), epo: [{ days: 10, factor: 1.2 }, { days: 45, factor: 1.3 }] };
  assert.ok(!documentSet(i).docs.some((d) => d.kind === 'epo_form'));
  const o = documentSet(i, { epoOverride: true });
  const epo = o.docs.find((d) => d.kind === 'epo_form');
  assert.equal(epo.values['10%'], '60,000.00'); assert.equal(epo.values['20%'], '65,000.00');
});

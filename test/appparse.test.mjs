import test from 'node:test';
import assert from 'node:assert/strict';
import { mapApplication, pairsFromLines } from '../lib/appparse.mjs';

test('reads a flat application and never keeps SSN or birth date', () => {
  const lines = ['Business Information', 'Legal Business Name: Hester Sample Trucking LLC     DBA: Hester Freight', 'Federal Tax ID: 12-3456789    Entity Type: LLC',
    'Business Address: 100 Main St, Dallas, TX 75201', 'Business Phone: 214.555.0101   Email: Office@HesterSample.test', 'Date Business Started: 03/2015   Industry: Trucking',
    'Average Monthly Revenue: $185,000    Amount Requested: 150k', 'Owner Information', 'Owner Name: Pat Sample    Title: CEO    Ownership %: 60%',
    'SSN: 123-45-6789    Date of Birth: 01/02/1970', 'Cell Phone: (469) 555-0199   Email: pat@hestersample.test', 'Owner 2', 'Name: Lee Sample   Ownership: 40   Cell: 4695550123'];
  const r = mapApplication(pairsFromLines(lines));
  assert.equal(r.fields.legal_name, 'Hester Sample Trucking LLC'); assert.equal(r.fields.dba, 'Hester Freight'); assert.equal(r.fields.ein, '12-3456789');
  assert.equal(r.fields.entity_type, 'LLC'); assert.equal(r.fields.city, 'Dallas'); assert.equal(r.fields.state, 'TX'); assert.equal(r.fields.zip, '75201');
  assert.equal(r.fields.phone, '(214) 555-0101'); assert.equal(r.fields.email, 'office@hestersample.test'); assert.equal(r.fields.start_date, '2015-03-01');
  assert.equal(r.fields.monthly_revenue, 185000); assert.equal(r.fields.requested, 150000);
  assert.equal(r.owners[0].name, 'Pat Sample'); assert.equal(r.owners[0].ownership, 60); assert.equal(r.owners[0].cell, '(469) 555-0199');
  assert.equal(r.owners[1].name, 'Lee Sample'); assert.equal(r.owners[1].ownership, 40);
  assert.ok(!JSON.stringify(r).includes('6789') || JSON.stringify(r).includes('12-3456789'));
  assert.ok(!JSON.stringify(r).includes('123-45-6789') && !JSON.stringify(r).includes('1970'));
});

test('fillable form pairs: checkbox entity type, owner section', () => {
  const r = mapApplication([{ label: 'Company Name', value: 'Acme Co', owner: 0 }, { label: 'S Corporation', checked: true, owner: 0 }, { label: 'Social Security #', value: '111-22-3333', owner: 1 },
    { label: 'Full Name', value: 'Jo Owner', owner: 1 }]);
  assert.equal(r.fields.legal_name, 'Acme Co'); assert.equal(r.fields.entity_type, 'S Corp'); assert.equal(r.owners[0].name, 'Jo Owner'); assert.ok(!JSON.stringify(r).includes('3333'));
});

test('wrapped values, empty owner 2, suite and address date ranges (layout like a real application)', async () => {
  const fs = await import('fs'); const src = fs.readFileSync(new URL('../lib/pdftext.js', import.meta.url), 'utf8');
  const mergeWrap = new Function('return ' + src.slice(src.indexOf('function mergeWrap'), src.indexOf('export async function pdfLines')).trim())();
  const row = (y, ...items) => ({ y, items: items.map(([x, s]) => ({ x, y, w: s.length * 5, s })) });
  const rows = [row(620, [77, 'Legal Company Name: SAMPLE DIVERSIFIED'], [340, 'DBA Name:']), row(608, [77, 'HOLDINGS LLC']),
    row(540, [77, 'Business Address: 6/2003-2/2026 100 COUNTY'], [340, 'Apt / Suite / Floor:']), row(528, [77, 'RD'])];
  for (let i = 1; i < rows.length; i++) mergeWrap(rows[i - 1], rows[i]);
  const lines = rows.filter((r) => r.items.length).map((r) => r.items.map((t) => t.s).join('   '));
  lines.push('Owner 1 Information', 'Full Name: Pat Sample   Ownership Percent: 100%', 'Owner 2 Information', 'Full Name:   Ownership Percent: ', 'Home Address:   Apt / Suite / Floor: ');
  const r = mapApplication(pairsFromLines(lines));
  assert.equal(r.fields.legal_name, 'SAMPLE DIVERSIFIED HOLDINGS LLC'); assert.equal(r.fields.dba, undefined);
  assert.equal(r.fields.address, '100 COUNTY RD'); assert.equal(r.owners.length, 1); assert.equal(r.owners[0].ownership, 100);
});

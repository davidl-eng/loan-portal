import test from 'node:test';
import assert from 'node:assert/strict';
import { mapApplication, pairsFromLines } from '../lib/appparse.mjs';

test('reads a flat application: owner SSN kept on the owner, birth date never', () => {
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
  assert.equal(r.owners[0].ssn, '123-45-6789'); assert.ok(!JSON.stringify(r.found).includes('123-45-6789'));
  assert.ok(!JSON.stringify(r).includes('1970') && !r.fields.ssn);
});

test('fillable form pairs: checkbox entity type, owner section', () => {
  const r = mapApplication([{ label: 'Company Name', value: 'Acme Co', owner: 0 }, { label: 'S Corporation', checked: true, owner: 0 }, { label: 'Social Security #', value: '111-22-3333', owner: 1 },
    { label: 'Full Name', value: 'Jo Owner', owner: 1 }]);
  assert.equal(r.fields.legal_name, 'Acme Co'); assert.equal(r.fields.entity_type, 'S Corp'); assert.equal(r.owners[0].name, 'Jo Owner'); assert.equal(r.owners[0].ssn, '111-22-3333'); assert.ok(!JSON.stringify(r.found).includes('111-22'));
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

import { pairsFromRows } from '../lib/appparse.mjs';
const R = (...segs) => ({ segs: segs.map(([x, s]) => ({ x, s })) });

test('labels beside values, no colons; wrapped address; audit trail ignored', () => {
  const rows = [R([40, 'Business Information']), R([40, 'Legal/Corporate Name'], [200, 'Sample Build Group, LLC']), R([40, 'Address'], [200, '1 Oak Rd, 1 Oak Rd']),
    R([200, 'West Chester, Pennsylvania, 19382']), R([40, 'Phone Number'], [200, '(484) 555-0100']), R([40, 'Tax ID / EIN'], [200, '201234567']),
    R([40, 'Date of Incorporation'], [200, 'March 12, 2005']), R([40, 'State of Incorporation'], [200, 'DE']), R([40, 'Entity Type']), R([40, 'LLC']),
    R([40, 'Credit Score'], [200, '700']), R([40, 'Business Owner Information']), R([40, 'Name'], [200, 'Pat Sample']), R([40, 'Ownership Percentage'], [200, '100']),
    R([40, 'SSN'], [200, '123-45-6789']), R([40, 'Date of Birth'], [200, 'June 25, 1972']), R([40, 'Cell Phone'], [200, '(484) 555-0199']),
    R([40, 'Business Partner Information']), R([40, 'Audit Trail']), R([40, 'TITLE'], [200, 'Sample Application'])];
  const r = mapApplication(pairsFromRows(rows)), f = r.fields;
  assert.equal(f.legal_name, 'Sample Build Group, LLC'); assert.equal(f.address, '1 Oak Rd'); assert.equal(f.city, 'West Chester'); assert.equal(f.state, 'PA'); assert.equal(f.zip, '19382');
  assert.equal(f.ein, '20-1234567'); assert.equal(f.start_date, '2005-03-12'); assert.equal(f.entity_type, 'LLC');
  assert.equal(r.owners.length, 1); assert.equal(r.owners[0].name, 'Pat Sample'); assert.equal(r.owners[0].ownership, 100); assert.equal(r.owners[0].cell, '(484) 555-0199');
  assert.ok(!JSON.stringify(r.found).includes('123-45') && !JSON.stringify(r).includes('1972') && !r.fields.ssn);
});

test('labels in columns with values underneath; heading between; nearest column wins', () => {
  const rows = [R([40, 'Business name'], [300, 'DBA']), R([40, "Sample Air Conditioning & Heating Service,"]), R([40, 'Inc']),
    R([40, 'First name'], [300, 'Last name']), R([42, 'Joe'], [298, 'Sample']), R([40, 'Personal Information']),
    R([84, 'Home Address'], [292, 'State'], [373, 'City'], [486, 'Zip Code']), R([87, '1 Knoll St'], [283, 'Florida'], [362, 'Tampa'], [478, '33612']),
    R([186, 'Requested Funding Amount'], [363, 'Industry']), R([56, 'Business Information']), R([170, '150000'], [343, 'Construction']),
    R([83, 'Business Address'], [292, 'State'], [373, 'City'], [486, 'Zip Code']), R([83, '4 Cortez Ave'], [286, 'Fl'], [364, 'Tampa'], [478, '33614']),
    R([83, 'Business Start Date'], [212, 'Legal Business Type'], [345, 'Telephone'], [468, 'Monthly Rev.']), R([86, '10/01/2015'], [205, 'Corporation'], [461, '80000']),
    R([56, 'ownership Verification']), R([83, 'Birth Date'], [201, 'SSN'], [333, 'EIN'], [464, 'Ownership %']), R([86, '11-23-1990'], [191, '123-45-6789'], [324, '59-1234567'], [461, '100'])];
  const r = mapApplication(pairsFromRows(rows)), f = r.fields;
  assert.equal(f.legal_name, "Sample Air Conditioning & Heating Service, Inc"); assert.equal(f.requested, 150000); assert.equal(f.industry, 'Construction');
  assert.equal(f.address, '4 Cortez Ave'); assert.equal(f.state, 'FL'); assert.equal(f.city, 'Tampa'); assert.equal(f.zip, '33614');
  assert.equal(f.start_date, '2015-10-01'); assert.equal(f.entity_type, 'Corporation'); assert.equal(f.monthly_revenue, 80000); assert.equal(f.ein, '59-1234567');
  assert.equal(r.owners[0].name, 'Joe Sample'); assert.equal(r.owners[0].address, '1 Knoll St, Tampa, FL 33612'); assert.equal(r.owners[0].ownership, 100);
  assert.ok(!JSON.stringify(r.found).includes('123-45') && !JSON.stringify(r).includes('1990') && !r.fields.ssn);
});

test('colon-less application with a broker header and side-by-side owner columns', async () => {
  const { pairsFromRows, mapApplication } = await import('../lib/appparse.mjs');
  const row = (...segs) => ({ segs: segs.map(([x, s]) => ({ x, s })) });
  const rows = [row([36, 'Account Executive: Jane Rep']), row([36, 'Email: rep@samplebroker.com']), row([36, 'Tel: (800) 555-0100']),
    row([200, 'BUSINESS INFORMATION']), row([36, 'Legal Name Sample Wiring LLC'], [300, 'Phone']), row([36, 'DBA'], [300, 'Fax']),
    row([36, 'Federal Tax ID 12-3456789'], [300, 'Email na']), row([36, 'Industry'], [120, 'Electrician'], [300, 'Address12 Main St']),
    row([36, 'City Sampletown'], [200, 'State TX'], [300, 'Zip77777']), row([36, 'PRIMARY OWNER'], [300, 'SECONDARY OWNER']),
    row([36, 'First NameJane'], [150, 'Last NameDoe'], [300, 'First NameJohn'], [400, 'Last NameRoe']), row([36, '% Ownership 60'], [300, '% Ownership 40']),
    row([36, 'Street Address1 Elm St'], [300, 'Street Address2 Oak St'])];
  const r = mapApplication(pairsFromRows(rows));
  assert.equal(r.fields.legal_name, 'Sample Wiring LLC');
  assert.equal(r.fields.ein, '12-3456789');
  assert.equal(r.fields.industry, 'Electrician');
  assert.equal(r.fields.address, '12 Main St');
  assert.ok(!r.fields.dba && !r.fields.email && !r.fields.phone, 'no broker details or label bleed');
  assert.deepEqual(r.owners.map((o) => [o.name, o.ownership, o.address]), [['Jane Doe', 60, '1 Elm St'], ['John Roe', 40, '2 Oak St']]);
});

import { unshift } from '../lib/pdftext.js';
test('shifted text layers are decoded (made-up data)', () => {
  const enc = (s) => s.replace(/[\x20-\x7a]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 29));
  assert.equal(unshift(enc('Business Name:')), 'Business Name:');
  assert.equal(unshift('Acme LLC'), 'Acme LLC');
  assert.equal(unshift('NY'), 'NY');
});
test('a row of "Label:" with values on the next row (made-up data)', () => {
  const rows = [{ segs: [{ x: 10, s: 'Legal Business Name:' }, { x: 300, s: 'DBA Name:' }] }, { segs: [{ x: 10, s: 'Sample Widgets LLC' }] },
    { segs: [{ x: 10, s: 'Business Start Date:' }, { x: 200, s: 'Nature of Business:' }, { x: 400, s: 'Tax ID Number:' }] }, { segs: [{ x: 10, s: '01/02/2015' }, { x: 200, s: 'Bakery' }, { x: 400, s: '12-3456789' }] }];
  const r = mapApplication(pairsFromRows(rows));
  assert.equal(r.fields.legal_name, 'Sample Widgets LLC'); assert.equal(r.fields.industry, 'Bakery'); assert.equal(r.fields.ein, '12-3456789');
});

test('owner items in the business section, TAX-ID, headings never taken as values (made-up data)', () => {
  const r = mapApplication([
    { label: 'Business Name', value: 'Sample Holdings LLC', owner: 0 }, { label: 'Full Name', value: 'Pat Sample', owner: 0 },
    { label: 'Federal Tax-ID', value: '12-3456789', owner: 0 }, { label: 'Merchant/Owner %', value: '100%', owner: 0 },
    { label: 'Owner Preferred Email', value: 'APPLICANT INFORMATION', owner: 0 }, { label: 'Credit Score', value: '700   % Of Ownership: 100', owner: 1 },
    { label: 'DBA Name', value: 'Legal Business Name: Sample Holdings LLC', owner: 0 }]);
  assert.equal(r.fields.legal_name, 'Sample Holdings LLC'); assert.equal(r.fields.ein, '12-3456789'); assert.ok(!r.fields.email); assert.ok(!r.fields.dba);
  assert.equal(r.owners[0].name, 'Pat Sample'); assert.equal(r.owners[0].ownership, 100);
});

import { unspaceLetters } from '../lib/appparse.mjs';
test('letter-spaced labels, State / Zip, new date formats, sub-labels under boxes (made-up data)', () => {
  assert.equal(unspaceLetters('L E G A L B U S I N E S S N A M E'), 'LEGAL BUSINESS NAME'); assert.equal(unspaceLetters('J R K'), 'J R K');
  const r = mapApplication([{ label: 'State / Zip', value: 'GA 31093', owner: 0 }, { label: 'Time in Business', value: '12-Oct-2015 dd-MMM-yyyy', owner: 0 },
    { label: 'State Formed', value: 'CT', owner: 0 }, { label: 'Business Address', value: '12 Oak Blvd Warner Robins , GA 31093', owner: 0 }]);
  assert.equal(r.fields.state, 'GA'); assert.equal(r.fields.zip, '31093'); assert.equal(r.fields.start_date, '2015-10-12'); assert.equal(r.fields.org_state, 'CT');
  const R = (...segs) => ({ segs: segs.map(([x, s]) => ({ x, s })) });
  const p = mapApplication(pairsFromRows([R([40, 'Address *']), R([40, '1 Main St']), R([40, 'Street Address']), R([40, 'Address Line 2']), R([40, 'Springfield'], [300, 'IL']), R([40, 'City'], [300, 'State/Region/Province']), R([40, '62704'], [300, 'United States']), R([40, 'Postal / Zip Code'], [300, 'Country'])]));
  assert.equal(p.fields.city, 'Springfield'); assert.equal(p.fields.state, 'IL'); assert.equal(p.fields.zip, '62704');
});

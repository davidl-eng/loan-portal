import test from 'node:test';
import assert from 'node:assert/strict';
import { findEntities, normEntity } from '../lib/bgparse.mjs';

test('finds entities, skips the borrower, vendors and SSNs', () => {
  const lines = [
    'Comprehensive Report   LexisNexis Risk Solutions Inc',
    'Business Affiliations',
    'Company: SAMPLE LOGISTICS LLC   Status: Active   OK',
    'EXAMPLE PROPERTIES, INC.   Inactive',
    'Registered Agent: Sample Logistics, L.L.C.',
    'SAMPLE TRUCKING HOLDINGS LLC   Active',
    'SSN 123-45-6789   DOB 01/01/1980',
    'Officer of Ridge Line Partners LP since 2019',
  ];
  const r = findEntities(lines, ['Sample Trucking Holdings LLC']);
  const names = r.map((x) => x.name);
  assert.deepEqual(names.slice(0, 1), ['SAMPLE LOGISTICS LLC']);
  assert.equal(r[0].count, 2); assert.equal(r[0].status, 'ACTIVE');
  assert.ok(names.includes('EXAMPLE PROPERTIES INC'));
  assert.ok(names.includes('RIDGE LINE PARTNERS LP'));
  assert.ok(!names.some((n) => /LEXISNEXIS|TRUCKING/.test(n)));
  assert.ok(!JSON.stringify(r).includes('123-45'));
  assert.equal(normEntity('Acme, L.L.C.'), 'ACME LLC');
});

import { findClearEntities, isClear } from '../lib/bgparse.mjs';
test('CLEAR report: only the subject\'s own businesses, with state, status and type; mortgage lenders and UCC parties ignored', () => {
  const lines = ['Table of Contents', 'Subject', 'Work Affiliations', 'Corporate Filings', 'UCC Filings', 'Real Property & Deed Transfers', 'Page 1 of 9',
    'Report Section Summary', 'Subject (1)', 'Work Affiliations (2)', 'Quick Analysis Flags (1)', 'Corporate Filings (2)', 'UCC Filings (1)', 'Real Property & Deed Transfers (1)',
    'Subject', 'WORK AFFILIATIONS', 'Business   Title   Email', 'SAMPLE HAULING LLC', 'SAMPLE AUTO LLC',
    'Quick Analysis Flags',
    'Corporate Filings', 'SAMPLE AUTO LLC', 'Filing Date:   10/15/2026', 'State of Incorporation:   WISCONSIN', 'Status:   RESTORED TO GOOD STANDING Date Effective:   04/13/2026', 'Business Type:   DOMESTIC LIMITED LIABILITY CO',
    'Source: Corporate Detail', 'Business Name: SAMPLE HAULING LLC', 'Corporate Record', 'Filing Date: 04/14/2022', 'State of Incorporation: WI', 'Status: ACTIVE',
    'UCC Filings', 'SECURED PARTY FUNDING LLC', 'Real Property & Deed Transfers', 'BIG MORTGAGE CORP'];
  assert.ok(isClear(lines));
  const e = findClearEntities(lines, ['Sample Hauling LLC']);
  assert.deepEqual(e.map((x) => [x.name, x.state, x.status, x.type]), [['SAMPLE AUTO LLC', 'WISCONSIN', 'RESTORED TO GOOD STANDING', 'DOMESTIC LIMITED LIABILITY CO']]);
});

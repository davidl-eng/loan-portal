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

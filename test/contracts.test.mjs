import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { contractData, buildContract, stampSignatures, sha256hex } from '../lib/contracts.mjs';

const blank = async (n) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([612, 792]); return d.save(); };
const text = async (bytes) => { const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise; const out = [];
  for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((t) => t.str).join(' ')); return out; };
const a = { dealId: 'LOC-9001', name: 'Sample', legalName: 'SAMPLE HOLDINGS LLC', ein: '12-3456789', state: 'OK', limit: 300000, payDay: 4, payFreq: 'weekly', origPct: 0.01, nsfFee: 35,
  owners: [{ name: 'Pat Example', ssn: '123-45-6789' }], crossEntities: [{ name: 'SAMPLE LOGISTICS LLC' }],
  draws: [{ id: 'd1', date: '2026-12-21', amount: 50000, rate: 0.35, term: 26, feePct: 0.03, factor: 0, payAmt: 0 }] };
const signers = [{ name: 'Pat Example', title: 'Member', email: 'pat@example.com' }];

test('loan contract: terms from the draw, entities, no SSN; signing adds the record page', async () => {
  const D = contractData(a, { kind: 'loan', drawId: 'd1', date: '2026-12-20', signers });
  assert.equal(D.loan.count, 26); assert.equal(D.loan.number, 'LOC-9001-1'); assert.equal(D.loan.net, 45500);
  const draft = await buildContract(await blank(17), D), t = await text(draft);
  assert.equal(t.length, 17);
  assert.match(t[13], /SAMPLE LOGISTICS LLC/); assert.match(t[13], /Pat Example/);
  assert.match(t[14], /\$300,000\.00/); assert.match(t[15], /\$50,000\.00/); assert.match(t[15], /LOC-9001-1/);
  assert.ok(!t.join(' ').includes('123-45-6789'));
  const signed = await stampSignatures(draft, 'loan', [{ slot: 0, name: 'Pat Example', typed: 'Pat Example', email: 'pat@example.com', at: '2026-12-21T15:00:00Z', ip: '203.0.113.5', ua: 'test' }],
    { title: 'Test', dealId: 'LOC-9001', id: 'x', sha256: await sha256hex(draft), sentAt: '2026-12-20T15:00:00Z' });
  const s = await text(signed);
  assert.equal(s.length, 18); assert.match(s[17], /ELECTRONIC SIGNATURE RECORD/); assert.match(s[17], /203\.0\.113\.5/); assert.match(s[13], /Pat Example/);
});

test('loan confirmation is one page; MCA fills the disclosure', async () => {
  const c = await buildContract(await blank(17), contractData(a, { kind: 'loan_confirmation', drawId: 'd1', date: '2026-12-20', signers }));
  assert.equal((await text(c)).length, 1);
  const m = { ...a, draws: [{ ...a.draws[0], factor: 1.35, payAmt: 2596.15 }] };
  const t = await text(await buildContract(await blank(13), contractData(m, { kind: 'mca', drawId: 'd1', date: '2026-12-20', signers })));
  assert.match(t[0], /SAMPLE HOLDINGS LLC/); assert.match(t[0], /405,000\.00/); assert.match(t[0], /2,596\.15/); assert.match(t[0], /Thursday/);
});

import { kindsFor } from '../lib/contracts.mjs';
test('a login limited to some brands only gets their agreements', () => {
  assert.deepEqual(kindsFor(['epic']), ['epic']);
  assert.deepEqual(kindsFor(['trueline']), ['loan', 'loan_confirmation', 'mca']);
  assert.deepEqual(kindsFor(['trueline', 'orange']), ['loan', 'loan_confirmation', 'mca', 'orange']);
});

import { NextResponse } from 'next/server';
import { staffOnly } from '../../guard';
import { buildLetter, LETTERS } from '@/lib/letters.mjs';
import { revalidatePath } from 'next/cache';
import { loadBrands } from '@/lib/data';

const str = (fd, k, max = 200) => String(fd.get(k) || '').trim().slice(0, max);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const amt = (fd, k) => { const n = Number(String(fd.get(k) || '').replace(/[$,\s]/g, '')); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; };
const fail = (msg) => new NextResponse(`<p style="font-family:sans-serif">${msg.replace(/</g, '&lt;')} <a href="javascript:history.back()">Go back</a></p>`, { status: 400, headers: { 'content-type': 'text/html' } });

// Builds a letter on a brand's letterhead and opens it. With a deal and "save", it is also filed under the deal's Documents.
export async function POST(req) {
  const { sb, profile } = await staffOnly();
  const fd = await req.formData();
  const kind = LETTERS[str(fd, 'kind', 10)] ? str(fd, 'kind', 10) : null; if (!kind) return fail('Choose which letter.');
  const date = str(fd, 'date', 10); if (!isDate(date)) return fail('Enter the letter date.');
  const merchant = str(fd, 'merchant', 160); if (!merchant) return fail('Enter the merchant’s legal name.');
  const b = (await loadBrands(sb)).find((x) => x.code === str(fd, 'brand', 40)); if (!b) return fail('Choose the brand.');
  if (kind !== 'zbl') { const { data: w } = await sb.from('brand_payoff_wire').select('*').eq('brand', b.code).maybeSingle(); b.wire = w || null; }
  const f = { merchant, date, agreementName: str(fd, 'agreement_name', 80) || null, agreementDate: isDate(str(fd, 'agreement_date', 10)) ? str(fd, 'agreement_date', 10) : null, signer: str(fd, 'signer', 80) || null };
  if (kind === 'epo') {
    Object.assign(f, { short: str(fd, 'short', 12) || (b.name.split(/\s+/).map((w) => w[0]).join('').toUpperCase()), price: amt(fd, 'price'), rtr: amt(fd, 'rtr'), pct: str(fd, 'pct', 10).replace(/%/g, ''), pay: amt(fd, 'pay'), freq: str(fd, 'freq', 10) || 'weekly', from: isDate(str(fd, 'from', 10)) ? str(fd, 'from', 10) : null,
      tiers: [1, 2, 3].map((n) => ({ amount: amt(fd, `t${n}_amount`), days: Math.round(amt(fd, `t${n}_days`)) })).filter((t) => t.amount > 0 && t.days > 0) });
    if (!f.tiers.length) return fail('Enter at least one payoff amount and number of days.');
  }
  if (kind === 'payoff') {
    Object.assign(f, { amount: amt(fd, 'amount'), balance: amt(fd, 'balance') || null, contact: str(fd, 'contact', 100) || null, goodThrough: str(fd, 'good_through', 10), instructions: str(fd, 'instructions', 400) });
    if (!isDate(f.goodThrough)) return fail('Enter the date the payoff amount is good through.');
  }
  const logo = await sb.storage.from('deal-docs').download(`templates/logos/${b.code}.png`);
  const bytes = await buildLetter(kind, b, f, logo.data ? new Uint8Array(await logo.data.arrayBuffer()) : null);
  const name = `${LETTERS[kind]} - ${merchant}`.replace(/[^\w .,&()-]/g, '').slice(0, 110) + '.pdf';
  const accountId = str(fd, 'account_id', 60);
  if (accountId && fd.get('save')) {
    const path = `${accountId}/letters/${crypto.randomUUID()}.pdf`;
    const up = await sb.storage.from('deal-docs').upload(path, bytes, { contentType: 'application/pdf' });
    if (up.error) return fail(`The letter was made but could not be filed under the deal: ${up.error.message}`);
    const { error: ie } = await sb.from('account_docs').insert({ account_id: accountId, kind: 'letter', file_path: path, file_name: name, uploaded_by: profile.email, shared: !!fd.get('share') });
    if (ie) return fail(`The letter was made but could not be filed under the deal: ${ie.message}`);
    revalidatePath(`/admin/accounts/${accountId}`);
  }
  return new NextResponse(bytes, { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}"` } });
}

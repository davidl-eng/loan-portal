// Letters on a brand's letterhead: zero balance letter, early payoff addendum, payoff letter.
// Pure: takes the brand's letterhead details (and logo bytes) plus the letter's facts, returns PDF bytes.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const LETTERS = { zbl: 'Zero balance letter', epo: 'Early payoff addendum', payoff: 'Payoff letter' };
const money = (x) => '$' + Number(x || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const longDate = (iso) => (iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
const clean = (t) => String(t ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ');

function wrap(font, text, size, width) {
  const out = [];
  for (const para of clean(text).split('\n')) {
    let cur = '';
    for (const w of para.split(/\s+/).filter(Boolean)) { const t = cur ? cur + ' ' + w : w; if (font.widthOfTextAtSize(t, size) > width && cur) { out.push(cur); cur = w; } else cur = t; }
    out.push(cur);
  }
  return out;
}

// The brand's wire instructions as printed (centered block), from its payoff wire record. Empty if none is set up.
export function wireLines(w) {
  if (!w || !w.account_number || !w.routing) return [];
  return [w.bank_name, w.account_name ? `c/o ${w.account_name}` : null, w.holder_address, `Account #: ${w.account_number}`, `Wire Routing #: ${w.routing}`].filter(Boolean);
}

// What each letter says. f: { merchant, agreementDate, date, ...letter facts }; b: brand
export function letterBody(kind, b, f) {
  const lender = b.legal_name || b.name;
  if (kind === 'zbl') return {
    re: `Zero Balance Letter for: ${f.merchant}`,
    paras: [`This letter is to confirm that the remaining balance is $0.00 on the account for the ${f.agreementName || 'Merchant Agreement'} between ${lender} and ${f.merchant}${f.agreementDate ? ` dated ${longDate(f.agreementDate)}` : ''}.`,
      'It has been a pleasure working with you, as you are a valued client. Should you need anything else, please contact me via email or phone. Thank you!'],
  };
  if (kind === 'epo') {
    const short = f.short || 'Funder';
    const tiers = (f.tiers || []).filter((t) => +t.amount > 0 && +t.days > 0);
    return {
      re: `Early Pay Off Addendum to ${f.agreementName || 'Merchant Agreement'} between ${f.merchant} ("Merchant") and ${lender} ("${short}")${f.agreementDate ? ` dated ${longDate(f.agreementDate)}` : ''}`,
      paras: [`Per the above referenced ${f.agreementName || 'Merchant Agreement'}, Merchant sold, assigned, & transferred to ${short} "Total Gross Receipts" in consideration of the "Purchase Price" of ${money(f.price)} until the "Receipts Purchased Amount" of ${money(f.rtr)} has been remitted${f.pct ? ` at a "Specified Percentage" of ${f.pct}%` : ''} and "Specific ${f.freq || 'weekly'} Amount" of ${money(f.pay)}.`,
        `${short} hereby agrees to accept the following "Receipts Purchased Amount" if the balance is paid in full early, within the specified time periods:`,
        ...tiers.map((t, i) => `${i + 1}) If the merchant pays the amount of ${money(t.amount)} within ${t.days} days${f.from ? ` of ${longDate(f.from)}` : ''}, their account will be considered paid in full.`),
        ...(wireLines(b.wire).length ? ['Early payoff amounts must be wired to the account below:', { wire: wireLines(b.wire) }] : []),
        'All other terms of the Merchant Agreement remain in full force and effect until the account is paid in full.'],
    };
  }
  return { // payoff
    re: `Payoff Letter for: ${f.merchant}`,
    paras: [`As of ${longDate(f.date)}, the amount needed to pay the ${f.agreementName || 'Merchant Agreement'} between ${lender} and ${f.merchant}${f.agreementDate ? ` dated ${longDate(f.agreementDate)}` : ''} in full is ${money(f.amount)}.`,
      `This payoff amount is good through ${longDate(f.goodThrough)}. Any payment that is returned, or any scheduled payment that clears before the payoff is received, changes this amount; please contact us for an updated figure after that date.`,
      ...(wireLines(b.wire).length ? ['Please wire the payoff amount to the account below:', { wire: wireLines(b.wire) }] : []),
      f.instructions ? `${wireLines(b.wire).length ? 'Additional instructions' : 'Payment instructions'}: ${f.instructions}` : (wireLines(b.wire).length ? null : 'Please contact us for payment instructions.'),
      'Once the payoff amount has been received and cleared, we will confirm in writing that the balance is $0.00.'].filter(Boolean),
  };
}

export async function buildLetter(kind, b, f, logoBytes) {
  const pdf = await PDFDocument.create(), page = pdf.addPage([612, 792]);
  const tr = await pdf.embedFont(StandardFonts.TimesRoman), tb = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const ink = rgb(0.1, 0.1, 0.1), W = 612, L = 72, width = W - 2 * L;
  let y = 740;
  if (logoBytes?.length) {
    try {
      const img = await pdf.embedPng(logoBytes), s = Math.min(200 / img.width, 70 / img.height);
      page.drawImage(img, { x: (W - img.width * s) / 2, y: y - img.height * s, width: img.width * s, height: img.height * s }); y -= img.height * s + 12;
    } catch { /* not a PNG: letterhead text only */ }
  } else { const t = clean(b.name); page.drawText(t, { x: (W - tb.widthOfTextAtSize(t, 18)) / 2, y: y - 18, size: 18, font: tb, color: ink }); y -= 30; }
  for (const t of [b.letter_address, [b.support_email, b.support_phone].filter(Boolean).join('  |  ')].filter(Boolean).map(clean)) {
    page.drawText(t, { x: (W - tr.widthOfTextAtSize(t, 10)) / 2, y, size: 10, font: tr, color: ink }); y -= 13;
  }
  y -= 6; page.drawLine({ start: { x: L, y }, end: { x: W - L, y }, thickness: 0.6, color: rgb(0.6, 0.6, 0.6) }); y -= 36;
  const body = letterBody(kind, b, f);
  page.drawText(`Date: ${longDate(f.date)}`, { x: L, y, size: 11.5, font: tr, color: ink }); y -= 26;
  const re = wrap(tb, 'RE: ' + body.re, 11.5, width);
  for (const ln of re) { page.drawText(ln, { x: L, y, size: 11.5, font: tb, color: ink }); y -= 15; }
  y -= 12;
  for (const p of body.paras) {
    if (p && p.wire) { for (const t of p.wire.map(clean)) { const f2 = /^Account #|^Wire Routing #/.test(t) ? tb : tr; page.drawText(t, { x: (W - f2.widthOfTextAtSize(t, 11.5)) / 2, y, size: 11.5, font: f2, color: ink }); y -= 15; } y -= 10; continue; }
    for (const ln of wrap(tr, p, 11.5, width)) { page.drawText(ln, { x: L, y, size: 11.5, font: tr, color: ink }); y -= 15; } y -= 10; }
  y -= 14;
  for (const t of ['Sincerely,', '', '', clean(f.signer || b.letter_signoff || 'Authorized Account Manager'), clean(b.legal_name || b.name), b.support_email || ''].map(clean)) {
    if (t) page.drawText(t, { x: L, y, size: 11.5, font: tr, color: ink }); y -= 15;
  }
  pdf.setTitle(`${LETTERS[kind]} - ${clean(f.merchant)}`);
  return pdf.save();
}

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
  const brandOwn = BRAND_WORDING[b.code]?.(kind, b, f); if (brandOwn) return brandOwn;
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

// The brands' own wording for payoff and zero balance letters (from the contracts team's letters), and Orange's early
// payoff addendum as it goes out with a new contract. Returns null where the generic wording above applies.
const CONSOLIDATION = (who, lender, fee) => `By issuance of this letter or statement, ${who} is hereby advised and understands that engagement of, or agreement with, any company or organization who provides and engages in debt consolidation, restructuring or similar service, or procuring debt consolidation, restructuring or similar financing, is an Event of Default under the Agreement, which entitles ${lender} to enforce all of its rights and remedies, including ${fee}.`;
const THANKS = 'It has been a pleasure working with you, as you are a valued client. Should you need anything else, please contact me via email or phone. Thank you!';
const mdyOf = (iso) => (iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: 'UTC' }) : '');
function brandWording(kind, b, f) {
  const code = b.code, biz = clean(f.merchant).toUpperCase(), short = b.name || b.legal_name, wire = wireLines(b.wire);
  const payBy = f.goodThrough ? mdyOf(f.goodThrough) : '';
  if (kind === 'epo' && f.withContract && code === 'orange') return {
    re: `Early Pay Off Addendum to Merchant Agreement between ${biz} ("Merchant") and Orange Advance LLC ("OA") dated`,
    paras: [`Per the above referenced Merchant Agreement, Merchant sold, assigned, & transferred to OA "Total Gross Receipts" in consideration of the "Purchase Price" of $${f.priceText} until the "Receipts Purchased Amount" of $${f.rtrText} has been remitted at a "Specified Percentage" of ${f.pct}% and "Specific ${f.freq} Amount" of $${f.payText}.`,
      'OA hereby agrees to accept the following "Receipts Purchased Amount" if the balance is paid in full early, within the specified time periods:',
      ...f.tiers.map((t, i) => `${i + 1}) If the merchant pays the amount of $${t.amountText} within ${t.days} days their account will be considered paid in full.`)],
    sign: ['Sincerely,', '', 'Authorized Account Manager'], blankDate: true,
  };
  if (kind === 'zbl') {
    if (code === 'orange') return { re: `Zero Balance Letter for ${biz}`, paras: [`This letter is to confirm that the remaining balance is $0.00 on the account for the Merchant Agreement${f.agreementDate ? ` dated ${mdyOf(f.agreementDate)}` : ''} between ${biz} ("Merchant") and Orange Advance ("OA").`, THANKS], sign: ['Sincerely,', 'Underwriting & Account Management'] };
    if (code === 'montium') return { re: `Zero Balance Letter for ${biz}`, paras: [`This letter is to confirm that the remaining balance is $0.00 on the account for the Merchant Agreement${f.agreementDate ? ` dated ${mdyOf(f.agreementDate)}` : ''} between MONTIUM ADVANCE LLC and ${biz}.`, THANKS], sign: ['Sincerely,', 'Underwriting & Account Management'] };
    if (code === 'epic' || code === 'fantastic') return { re: `Zero Balance Letter for: ${biz}`, paras: [`This letter is to confirm that the remaining balance is $0.00 on the account for the Merchant Agreement between ${code === 'fantastic' ? b.legal_name || short : short} and ${biz}.`, THANKS],
      sign: code === 'fantastic' ? [`Email: ${b.support_email || ''}`, b.support_phone ? `(${b.support_phone.slice(0, 3)}) ${b.support_phone.slice(4)}` : ''] : [b.support_email || ''] };
    return null;
  }
  if (kind !== 'payoff') return null;
  const balance = f.balance || f.amount;
  if (code === 'orange') return {
    re: null,
    paras: [`${clean(f.contact || f.merchant).toUpperCase()};`,
      `This letter is to confirm the remaining balance on the account for the Merchant Agreement dated ${f.agreementDate ? mdyOf(f.agreementDate) : '__________'} between ${biz} and Orange Advance LLC.`,
      `As of today, the remaining balance is ${money(balance)}. Orange Advance will accept ${money(f.amount)} if paid by ${payBy || mdyOf(f.date)}. Please wire to the account below and once received and settled, any outstanding daily payments that have not yet settled will be refunded to your business checking account within 3-5 business days from the receipt of the payoff wire.`,
      ...(wire.length ? [{ wire }] : ['Please contact us for wire instructions.']),
      `The discount is only valid if the payoff is paid by ${biz}. Payments provided by third parties will not be eligible for discounts.`,
      `${CONSOLIDATION(biz, 'Orange Advance', "a default fee in the amount of $2,500.00, and reasonable attorney's fees and costs of collection in the amount of 25% of the financing amount")} If you have any questions or concerns, please contact us at ${b.support_phone || ''} or ${b.support_email || ''}`],
    sign: ['Sincerely,', 'Underwriting Manager for Orange Advance LLC'],
  };
  if (!['epic', 'fantastic', 'montium'].includes(code)) return null;
  const by = payBy ? `by ${payBy}` : 'today';
  const onlyToday = { epic: `This Balance is only eligible if balance is paid ${by}.`, fantastic: `This Discount Balance is only eligible if balance is paid ${by}.`, montium: `This Balance is only eligible if the balance is paid ${by}.` }[code];
  return {
    re: null,
    paras: [`This letter is to confirm the remaining balance on the account for the Merchant Agreement ${code === 'montium' ? `between Montium Advance LLC and ${biz}.` : `between ${biz} and ${short}.`}`,
      `As of today, the remaining balance is: ${money(balance)}\nIf you wish to pay off your account today, please wire: ${money(f.amount)} (Discounted Balance, if Applicable)`,
      { bold: onlyToday }, ...(wire.length ? [{ wire }] : ['Please contact us for wire instructions.']),
      `${CONSOLIDATION('merchant', short, 'a Default Fee of $10,000.00')} If you require any assistance, please contact:`],
    sign: code === 'fantastic' ? [`Any questions please feel free to call: ${b.support_phone || ''}`, b.support_email || ''] : [b.support_email || ''],
  };
}
const BRAND_WORDING = { orange: brandWording, epic: brandWording, fantastic: brandWording, montium: brandWording };

export async function buildLetter(kind, b, f, logoBytes) {
  const pdf = await PDFDocument.create(), page = pdf.addPage([612, 792]);
  const tr = await pdf.embedFont(StandardFonts.TimesRoman), tb = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const ink = rgb(0.1, 0.1, 0.1), W = 612, L = 72, width = W - 2 * L;
  let y = 740;
  if (logoBytes?.length) {
    try {
      const img = await pdf.embedPng(logoBytes).catch(() => pdf.embedJpg(logoBytes)), s = Math.min(200 / img.width, 70 / img.height);
      page.drawImage(img, { x: (W - img.width * s) / 2, y: y - img.height * s, width: img.width * s, height: img.height * s }); y -= img.height * s + 12;
    } catch { /* not a PNG: letterhead text only */ }
  } else { const t = clean(b.name); page.drawText(t, { x: (W - tb.widthOfTextAtSize(t, 18)) / 2, y: y - 18, size: 18, font: tb, color: ink }); y -= 30; }
  for (const t of [b.letter_address, [b.support_email, b.support_phone].filter(Boolean).join('  |  ')].filter(Boolean).map(clean)) {
    page.drawText(t, { x: (W - tr.widthOfTextAtSize(t, 10)) / 2, y, size: 10, font: tr, color: ink }); y -= 13;
  }
  y -= 6; page.drawLine({ start: { x: L, y }, end: { x: W - L, y }, thickness: 0.6, color: rgb(0.6, 0.6, 0.6) }); y -= 36;
  const body = letterBody(kind, b, f);
  page.drawText(body.blankDate ? 'DATE:' : `Date: ${longDate(f.date)}`, { x: L, y, size: 11.5, font: tr, color: ink }); y -= 26;
  const re = body.re ? wrap(tb, 'RE: ' + body.re, 11.5, width) : [];
  for (const ln of re) { page.drawText(ln, { x: L, y, size: 11.5, font: tb, color: ink }); y -= 15; }
  y -= 12;
  for (const p of body.paras) {
    if (p && p.wire) { for (const t of p.wire.map(clean)) { const f2 = /^Account #|^Wire Routing #/.test(t) ? tb : tr; page.drawText(t, { x: (W - f2.widthOfTextAtSize(t, 11.5)) / 2, y, size: 11.5, font: f2, color: ink }); y -= 15; } y -= 10; continue; }
    if (p && typeof p === "object" && p.bold) { for (const ln of wrap(tb, p.bold, 11.5, width)) { page.drawText(ln, { x: L, y, size: 11.5, font: tb, color: ink }); y -= 15; } y -= 10; continue; }
    for (const ln of wrap(tr, p, 11.5, width)) { page.drawText(ln, { x: L, y, size: 11.5, font: tr, color: ink }); y -= 15; } y -= 10; }
  y -= 14;
  for (const t of (body.sign || ['Sincerely,', '', '', clean(f.signer || b.letter_signoff || 'Authorized Account Manager'), clean(b.legal_name || b.name), b.support_email || '']).map(clean)) {
    if (t) page.drawText(t, { x: L, y, size: 11.5, font: tr, color: ink }); y -= 15;
  }
  pdf.setTitle(`${LETTERS[kind]} - ${clean(f.merchant)}`);
  return pdf.save();
}

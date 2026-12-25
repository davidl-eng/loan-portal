// Reads a voided check PDF's text: the routing number (9 digits that pass the ABA check) and the account number from
// the MICR line, and the bank's name if it's printed. Photos and scans have no text, so they can't be read here.
import { abaOk } from './ach.mjs';

export function readCheck(lines) {
  const text = lines.join('\n');
  // MICR symbols come out as ⑆ ⑈ ⑇ ⑉, letters (A/C/D) or punctuation: treat anything but digits as a separator
  for (const line of lines) {
    const groups = line.replace(/[^\d]+/g, ' ').trim().split(' ').filter(Boolean);
    const i = groups.findIndex((g) => g.length === 9 && abaOk(g));
    if (i < 0) continue;
    const after = groups.slice(i + 1).filter((g) => g.length >= 4 && g.length <= 17 && !(g.length === 9 && abaOk(g)));
    const account = after.sort((x, y) => y.length - x.length)[0];
    if (!account) continue;
    const BANK = /\b(bank|credit union|federal|savings|trust|bancorp|financial)\b/i;
    const seg = lines.slice(0, 25).flatMap((l) => l.split(/\s{2,}/)).find((t) => BANK.test(t) && !/pay to|order of|memo|dollars/i.test(t));
    return { routing: groups[i], account, bank: seg ? seg.trim().slice(0, 60) : '' };
  }
  return /\d{9}/.test(text) ? { routing: '', account: '', bank: '' } : null;
}

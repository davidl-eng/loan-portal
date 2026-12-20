// The "Tasks" sheet, built from debit instructions: one task per thing that has to happen on a date
// (pause, change amount, one-time debit, switch account, and the restart / back-to-normal when a step ends).
import { money, fdate } from './fmt.js';
import { DAYS } from './engine.mjs';
import { BRAND_SHORT } from './ach.mjs';

const shortBank = (label = '') => (label.match(/••\w+/) || [''])[0];
// "Trueline Daily $500.00", "Orange Weekly Thursday $3,181.82": the deal's regular debit, as in the sheet's "Current debit status"
export function currentDebit(a, normal) {
  const brand = BRAND_SHORT[a.brand || 'trueline'] || a.brand || 'Trueline';
  return `${brand} ${a.payFreq === 'daily' ? 'Daily' : `Weekly ${DAYS[a.payDay] || ''}`} ${money(normal || 0)}`.replace(/\s+/g, ' ');
}
// first scheduled payment date after `iso` on the deal (c from compute, instructions applied)
const nextPay = (c, iso) => (c.inst || []).map((i) => i.date).filter((d) => d > iso).sort()[0] || null;

// steps: instruction rows (no cancellations, not cancelled); deals: id -> { a, c }; label: bank id -> label; normalOf: id -> regular amount
export function taskRows(steps, deals, label, normalOf) {
  const out = [];
  for (const x of steps) {
    const r = deals[x.account_id]; if (!r) continue;
    const { a, c } = r, reg = money(normalOf(x.account_id)), amt = x.amount != null ? money(Number(x.amount)) : '';
    const from = x.bank_account_id ? ` from ${shortBank(label[x.bank_account_id]) || 'other account'}` : '';
    const base = { accountId: a.id, dealId: a.dealId, name: a.name, by: x.requested_email, created: x.created_at, note: x.note, stepId: x.id, kind: x.kind };
    const add = (due, text, kind = x.kind, extra = {}) => due && out.push({ ...base, due, text, kind, ...extra });
    const back = x.end_date ? nextPay(c, x.end_date) : null;
    if (x.kind === 'skip') {
      add(x.start_date, x.end_date ? (x.end_date === x.start_date ? `Pause debit on ${fdate(x.start_date)}` : `Pause debits ${fdate(x.start_date)} – ${fdate(x.end_date)}`) : `Pause debits from ${fdate(x.start_date)} until further notice`);
      add(back, `Restart debits at ${reg}`, 'restart');
    } else if (x.kind === 'amount') {
      if (x.end_date === x.start_date) add(x.start_date, `Debit ${amt} on ${fdate(x.start_date)} (that payment only)${from}`);
      else { add(x.start_date, `Change debits to ${amt}${x.end_date ? ` through ${fdate(x.end_date)}` : ' until further notice'}${from}`); add(back, `Raise debits back to full amount (${reg})`, 'restart'); }
    } else if (x.kind === 'extra') add(x.start_date, `One-time debit ${amt}${from}`);
    else if (x.kind === 'account') {
      add(x.start_date, `Debit from ${shortBank(label[x.bank_account_id]) || 'other account'}${x.end_date ? ` through ${fdate(x.end_date)}` : ' until further notice'}`);
      add(back, 'Switch debits back to the primary account', 'restart', { primary: true });
    } else if (x.kind === 'resume') add(x.start_date, `Restart debits at ${reg}`);
  }
  return out.sort((p, q) => (p.due < q.due ? -1 : p.due > q.due ? 1 : p.dealId.localeCompare(q.dealId)));
}

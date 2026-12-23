// Plain-English wording for debit instructions, shared by the deal log, the deal-changes board and the email.
import { compute } from './engine.mjs';
const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fdate = (d) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');

// steps saved together share a timestamp: list them by date, and on the same date skip, one-time debit, account switch, then amount
const RANK = { resume: 0, skip: 1, extra: 2, account: 3, amount: 4, cancel: 5 };
export const byStep = (x, y) => (x.start_date || '').localeCompare(y.start_date || '') || RANK[x.kind] - RANK[y.kind];
export const KIND = { skip: 'Stop debits', amount: 'Change the payment', extra: 'One-time debit', account: 'Debit another account', resume: 'Resume regular payment', cancel: 'Cancellation' };
const range = (s, e, open) => (e && e !== s ? `${fdate(s)} to ${fdate(e)}` : e ? fdate(s) : `${fdate(s)} ${open}`);
// x: an instruction row (start_date/end_date/amount/bank_account_id); bank: id -> label
// The deal's regular payment with no instructions, for "debits go back to the regular $500.00 a day".
export function regularOf(a, asOf) {
  const c = compute({ ...a, changes: [] }, asOf);
  // dates: the regular payment dates from today on, so the form can show exactly which days a step debits
  const dates = [...new Set((c.inst || []).map((x) => x.date).filter((d) => d >= asOf))].sort().slice(0, 150);
  return { normal: Math.round((c.weeklyNow || c.nextAmt || 0) * 100) / 100, per: a.payFreq === 'daily' ? 'a day' : 'a week', dates };
}
// What happens once a step ends. ctx: { normal: the regular payment without instructions, per: 'a day' / 'a week' }
export function afterText(x, ctx = {}) {
  const reg = ctx.normal > 0 ? `the regular ${money(ctx.normal)}${ctx.per ? ' ' + ctx.per : ''}` : 'the regular payment';
  if (x.kind === 'skip' && !x.end_date) return 'Debits stay stopped until a "Resume regular payment" step is entered; the stopped payments are added to the end';
  if (x.kind === 'skip') return `Payments resume after ${fdate(x.end_date || x.start_date)} at ${reg}; the skipped payments are added to the end`;
  if (x.kind === 'resume') return `From then on ${reg} from the primary account`;
  if (x.kind === 'amount') return x.end_date ? `After ${fdate(x.end_date)} debits go back to ${reg}${x.bank_account_id ? ' from the primary account' : ''}` : `Stays at ${money(Number(x.amount))} until the instruction is cancelled`;
  if (x.kind === 'extra') return 'Regular payments are not changed';
  if (x.kind === 'account') return x.end_date ? `After ${fdate(x.end_date)} debits go back to the primary account` : 'Stays on this account until the instruction is cancelled';
  return '';
}
// x: an instruction row (start_date/end_date/amount/bank_account_id); bank: id -> label
export function stepText(x, bank = {}, ctx = {}) {
  const from = x.bank_account_id ? ` from ${bank[x.bank_account_id] || 'another account'}` : '';
  const then = (t) => { const a = afterText(x, ctx); return a ? `${t}. ${a}.` : t; };
  if (x.kind === 'skip' && !x.end_date) return then(`No debits from ${fdate(x.start_date)} until further notice`);
  if (x.kind === 'skip') return then(`No debit ${range(x.start_date, x.end_date || x.start_date)}`);
  if (x.kind === 'resume') return then(`Regular payment resumes on ${fdate(x.start_date)}; any stop, amount change or account switch still running ends the day before`);
  if (x.kind === 'amount' && x.end_date && x.end_date === x.start_date) return then(`Debit ${money(Number(x.amount))} on ${fdate(x.start_date)} (that payment only)${from}`);
  if (x.kind === 'amount') return then(`Debit ${money(Number(x.amount))} per payment ${x.end_date ? range(x.start_date, x.end_date) : `from ${fdate(x.start_date)} until further notice`}${from}`);
  if (x.kind === 'extra') return then(`One-time debit of ${money(Number(x.amount))} on ${fdate(x.start_date)}${from}`);
  if (x.kind === 'account') return then(`Debit from ${bank[x.bank_account_id] || 'another account'} ${x.end_date ? range(x.start_date, x.end_date) : `from ${fdate(x.start_date)} until further notice`}`);
  return 'Cancels an earlier instruction';
}

// Short pieces for the compact log rows (the full sentence goes in a tooltip).
const md = (iso) => (iso ? new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }) : '');
export const SHORT = { skip: 'Stop', amount: 'Change amount', extra: 'One-time debit', account: 'Switch account', resume: 'Resume', cancel: 'Cancel' };
export function stepDates(x) {
  if (x.kind === 'extra' || x.kind === 'resume') return md(x.start_date);
  if (!x.end_date) return `${md(x.start_date)} → open`;
  return x.end_date === x.start_date ? md(x.start_date) : `${md(x.start_date)} – ${md(x.end_date)}`;
}
export const shortBank = (label = '') => (label.match(/••\w+/) || [''])[0];
export const byName = (email) => String(email || 'unknown').split('@')[0];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// One instruction set (several steps entered together) as an email to accounting and underwriting.
export function instructionEmail({ dealId, name, steps, bank, by, when, note, bounce, link, ctx = {} }) {
  const subject = `Debit instructions: ${dealId} ${name} (${steps.length} step${steps.length === 1 ? '' : 's'})`;
  const rows = steps.map((x, i) => `<tr><td style="padding:6px 10px;border:1px solid #d0d5dd;text-align:center">${i + 1}</td><td style="padding:6px 10px;border:1px solid #d0d5dd"><b>${esc(KIND[x.kind])}</b></td><td style="padding:6px 10px;border:1px solid #d0d5dd">${esc(stepText(x, bank, ctx))}</td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;color:#1b2430;font-size:14px">
<p><b>${esc(by)}</b> entered debit instructions on <b>${esc(dealId)} ${esc(name)}</b> (${esc(when)}).</p>
${bounce ? `<p>About the bounce: ${esc(bounce)}</p>` : ''}
<table style="border-collapse:collapse;font-size:13px"><thead><tr style="background:#1f4e79;color:#fff"><th style="padding:6px 10px;border:1px solid #1f4e79">Step</th><th style="padding:6px 10px;border:1px solid #1f4e79">Instruction</th><th style="padding:6px 10px;border:1px solid #1f4e79">Detail</th></tr></thead><tbody>${rows}</tbody></table>
<p><b>Reason as given:</b> ${esc(note)}</p>
<p>The payment schedule, the customer's portal and the daily debit list are already updated. When a step ends, debits go back to the regular schedule as stated above. These instructions are permanent and stamped with who entered them; to undo one, cancel it on the deal.</p>
${link ? `<p><a href="${esc(link)}">Open the deal in the portal</a></p>` : ''}
<p style="color:#667085;font-size:12px">Sent by the Trueline Capital portal.</p></div>`;
  const text = [`${by} entered debit instructions on ${dealId} ${name} (${when}).`, bounce ? `About the bounce: ${bounce}` : '', ...steps.map((x, i) => `${i + 1}. ${KIND[x.kind]}: ${stepText(x, bank, ctx)}`), `Reason: ${note}`, link || ''].filter(Boolean).join('\n');
  return { subject, html, text };
}

// Fixed reasons: underwriting picks one (plus optional short details), so every instruction reads the same way.
export const REASONS = ['Merchant request – slow week / cash flow', 'Bounce – re-debit', 'Bounce – stop until merchant confirms funds', 'Merchant changed bank account',
  'Hardship – reduced payment agreed', 'Payoff or settlement arrangement', 'Holiday or bank closure', 'Correcting an earlier instruction', 'Other'];

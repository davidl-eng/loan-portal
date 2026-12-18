// Plain-English wording for debit instructions, shared by the deal log, the deal-changes board and the email.
const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(+n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fdate = (d) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');

// steps saved together share a timestamp: list them by date, and on the same date skip, one-time debit, account switch, then amount
const RANK = { skip: 0, extra: 1, account: 2, amount: 3, cancel: 4 };
export const byStep = (x, y) => (x.start_date || '').localeCompare(y.start_date || '') || RANK[x.kind] - RANK[y.kind];
export const KIND = { skip: 'Skip payments', amount: 'Change payment amount', extra: 'One-time debit', account: 'Switch debit account', cancel: 'Cancellation' };
const range = (s, e, open) => (e && e !== s ? `${fdate(s)} to ${fdate(e)}` : e ? fdate(s) : `${fdate(s)} ${open}`);
// x: an instruction row (start_date/end_date/amount/bank_account_id); bank: id -> label
export function stepText(x, bank = {}) {
  const from = x.bank_account_id ? ` from ${bank[x.bank_account_id] || 'another account'}` : '';
  if (x.kind === 'skip') return `No debit ${range(x.start_date, x.end_date || x.start_date)}; later payments move back`;
  if (x.kind === 'amount' && x.end_date && x.end_date === x.start_date) return `Debit ${money(Number(x.amount))} on ${fdate(x.start_date)} (that payment only)${from}`;
  if (x.kind === 'amount') return `Debit ${money(Number(x.amount))} per payment ${x.end_date ? range(x.start_date, x.end_date) : `from ${fdate(x.start_date)} until further notice`}${from}`;
  if (x.kind === 'extra') return `One-time debit of ${money(Number(x.amount))} on ${fdate(x.start_date)}${from}`;
  if (x.kind === 'account') return `Debit from ${bank[x.bank_account_id] || 'another account'} ${x.end_date ? range(x.start_date, x.end_date) : `from ${fdate(x.start_date)} until further notice`}; then back to the primary account`;
  return 'Cancels an earlier instruction';
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// One instruction set (several steps entered together) as an email to accounting and underwriting.
export function instructionEmail({ dealId, name, steps, bank, by, when, note, bounce, link }) {
  const subject = `Debit instructions: ${dealId} ${name} (${steps.length} step${steps.length === 1 ? '' : 's'})`;
  const rows = steps.map((x, i) => `<tr><td style="padding:6px 10px;border:1px solid #d0d5dd;text-align:center">${i + 1}</td><td style="padding:6px 10px;border:1px solid #d0d5dd"><b>${esc(KIND[x.kind])}</b></td><td style="padding:6px 10px;border:1px solid #d0d5dd">${esc(stepText(x, bank))}</td></tr>`).join('');
  const html = `<div style="font-family:Arial,sans-serif;color:#1b2430;font-size:14px">
<p><b>${esc(by)}</b> entered debit instructions on <b>${esc(dealId)} ${esc(name)}</b> (${esc(when)}).</p>
${bounce ? `<p>About the bounce: ${esc(bounce)}</p>` : ''}
<table style="border-collapse:collapse;font-size:13px"><thead><tr style="background:#1f4e79;color:#fff"><th style="padding:6px 10px;border:1px solid #1f4e79">Step</th><th style="padding:6px 10px;border:1px solid #1f4e79">Instruction</th><th style="padding:6px 10px;border:1px solid #1f4e79">Detail</th></tr></thead><tbody>${rows}</tbody></table>
<p><b>Reason as given:</b> ${esc(note)}</p>
<p>The payment schedule, the customer's portal and the daily debit list are already updated. These instructions are permanent and stamped with who entered them; to undo one, cancel it on the deal.</p>
${link ? `<p><a href="${esc(link)}">Open the deal in the portal</a></p>` : ''}
<p style="color:#667085;font-size:12px">Sent by the Trueline Capital portal.</p></div>`;
  const text = [`${by} entered debit instructions on ${dealId} ${name} (${when}).`, bounce ? `About the bounce: ${bounce}` : '', ...steps.map((x, i) => `${i + 1}. ${KIND[x.kind]}: ${stepText(x, bank)}`), `Reason: ${note}`, link || ''].filter(Boolean).join('\n');
  return { subject, html, text };
}

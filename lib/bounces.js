import 'server-only';
import { bounceTable } from '@/lib/bankreports.mjs';
import { sendEmail, esc } from '@/lib/notify';
import { emailsIn, parseRoutes, splitBounces } from '@/lib/bouncemail.mjs';
import { supabaseAdmin } from '@/lib/supabase/admin';

const usD = (iso) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '');
const usd = (n) => '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export function bounceMail(rows, reportDate, intro) {
  const t = bounceTable(rows);
  return { html: `<div style="font-family:Arial,sans-serif;color:#1b2430"><p>${esc(intro)}</p>${t.html}<p style="color:#667085;font-size:12px">Sent by the Trueline Capital portal from the bank's ACH Return Item report of ${usD(reportDate)}. Reply to this email or open the deal in the portal to enter instructions (skip, re-debit, change the amount).</p></div>`,
    text: [intro, '', t.text].join('\n') };
}
export const cleanRows = (rows) => (Array.isArray(rows) ? rows : []).slice(0, 2000).map((r) => ({ returnDate: String(r.returnDate || ''), id: String(r.id || '').slice(0, 40), name: String(r.name || '').slice(0, 120),
  funder: String(r.funder || '').slice(0, 80), amount: Math.abs(Number(r.amount) || 0), effective: String(r.effective || ''), code: String(r.code || '').slice(0, 80),
  account: String(r.account || '').replace(/\d(?=\d{4})/g, '').slice(-8), company: String(r.company || '').slice(0, 40), debitType: String(r.debitType || '').slice(0, 40), note: String(r.note || '').slice(0, 300) }));
export const reportKey = (reportDate, rows) => `${reportDate}|${rows.length}|${rows.reduce((t, r) => t + r.amount, 0).toFixed(2)}`;

// Sends one report: the full list to the bounce list (blank = Underwriting + Accounting logins), and each underwriter one
// email with only their deals (deal's underwriter email, or a funder/brand route in ACH settings).
export async function deliverBounces(sb, { reportDate, rows, manual = false }) {
  const clean = cleanRows(rows);
  if (!clean.length) return { sent: false, why: 'No returns in this report, so there is nothing to send.' };
  const total = Math.round(clean.reduce((t, r) => t + r.amount, 0) * 100) / 100, key = reportKey(reportDate, clean);
  const admin = supabaseAdmin();
  const [{ data: s }, { data: staff }, { data: accts }] = await Promise.all([sb.from('ach_settings').select('bounce_emails,bounce_routes').eq('id', 1).maybeSingle(),
    (admin || sb).from('profiles').select('email,role').in('role', ['underwriting', 'accounting']).eq('no_auto_email', false), sb.from('accounts').select('deal_id,underwriter_email')]);
  let full = emailsIn(s?.bounce_emails);
  if (!full.length) full = emailsIn((staff || []).map((p) => p.email).join(','));
  const { per } = splitBounces(clean, { full, accts: accts || [], routes: parseRoutes(s?.bounce_routes) });
  const results = [];
  if (full.length) { const b = bounceMail(clean, reportDate, `${plural(clean.length, 'payment')} came back on the bank's return report of ${usD(reportDate)}, ${usd(total)} in all.`);
    results.push({ to: full, ...(await sendEmail({ to: full.slice(0, 40), subject: `Bounce report ${usD(reportDate)}: ${plural(clean.length, 'return')}, ${usd(total)}`, html: b.html, text: b.text })) }); }
  for (const [e, mine] of Object.entries(per)) {
    const t = mine.reduce((x, r) => x + r.amount, 0);
    const b = bounceMail(mine, reportDate, `${plural(mine.length, 'payment')} on your deals came back on the bank's return report of ${usD(reportDate)}, ${usd(t)} in all.`);
    results.push({ to: [e], ...(await sendEmail({ to: [e], subject: `Your bounces ${usD(reportDate)}: ${plural(mine.length, 'return')}, ${usd(t)}`, html: b.html, text: b.text })) });
  }
  if (!results.length) return { sent: false, why: 'No one to send it to: add addresses under ACH settings → Bounce report, or give someone an Underwriting or Accounting login.' };
  const ok = results.filter((r) => r.sent), to = ok.flatMap((r) => r.to);
  if (!ok.length) return { sent: false, why: results[0].why };
  await sb.from('bounce_reports').insert({ report_key: manual ? `${key}|manual|${Date.now()}` : key, report_date: /^\d{4}-\d{2}-\d{2}$/.test(reportDate) ? reportDate : null, items: clean.length, total, sent_to: to, manual });
  return { sent: true, to, underwriters: Object.keys(per).length, failed: results.filter((r) => !r.sent).map((r) => `${r.to.join(', ')}: ${r.why}`) };
}

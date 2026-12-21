import 'server-only';
import { loadAll } from '@/lib/data';
import { compute, d2n, n2d, isBiz } from '@/lib/engine.mjs';
import { abaOk, bankMap, dailyData } from '@/lib/ach.mjs';
import { notifyStaff } from '@/lib/notify';
import { money } from '@/lib/fmt';
import { deliverBounces } from '@/lib/bounces';

const SITE = 'https://portal.trueline.capital';
export function nyNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}
const hhmm = (t, d) => (/^\d{1,2}:\d{2}$/.test(t || '') ? t.padStart(5, '0') : d);
async function banksFor(sb) {
  const { data } = await sb.from('bank_accounts').select('id,account_id,bank_name,routing,last4,is_primary,nickname').eq('active', true);
  return bankMap(data);
}
const fd = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

// Same-day reminder: what's due today on portal deals and not yet in an ACH file, plus the reminder for the other brands' sheet.
export async function sameDayEmail(sb, D, s) {
  const list = await loadAll(sb), banks = await banksFor(sb), rows = [];
  for (const { a } of list) {
    if (a.status === 'closed' || /^TEST-/.test(a.dealId || '')) continue;
    const c = compute(a, n2d(d2n(D) + 1));
    const due = c.inst.filter((i) => i.date === D).reduce((t, i) => t + i.due - i.pInt - i.pPrin - i.pendInt - i.pendPrin, 0);
    if (due > 0.004) rows.push({ a, due: Math.round(due * 100) / 100, b: banks[a.id] });
  }
  const tot = rows.reduce((t, r) => t + r.due, 0), cut = hhmm(s?.sameday_cutoff, '11:30');
  const lines = [`Same-day ACH for ${fd(D)}: the bank's same-day cut-off is ${cut}.`, '',
    rows.length ? `Portal deals due today and not yet in an ACH file (${rows.length}, ${money(tot)}):` : 'No portal deals have a payment due today that still needs a file.',
    ...rows.map((r) => `• ${r.a.dealId} ${r.a.name}: ${money(r.due)}, ${r.b?.ok ? r.b.label : 'NO BANK ACCOUNT ON FILE (cannot be debited)'}`), '',
    'To do before the cut-off:', '1. Portal deals: Accounting → Daily cash report → initiate the debits, then ACH batches → build the file.',
    '2. Other brands: Accounting → Daily ACH file → build the same-day file from the sheet.', '3. Upload both to Bank United and mark the batches sent.'];
  const r = await notifyStaff(`Same-day ACH: ${rows.length ? `${rows.length} due today (${money(tot)}), ` : ''}file by ${cut}`, lines, `${SITE}/admin/accounting?tab=daily`, 'Open the daily cash report');
  return `${rows.length} due, ${r.sent ? 'sent' : 'not sent: ' + r.why}`;
}

// Daily cash report: money in today, and what to initiate for the next business day.
export async function dailyEmail(sb, D, s) {
  const list = await loadAll(sb), R = dailyData(list, D, true, await banksFor(sb), compute);
  const S = (k) => Math.round(R.deals.reduce((t, d) => t + d[k], 0) * 100) / 100;
  const deb = R.deals.filter((d) => d.debit > 0.004), cr = R.deals.filter((d) => d.credit > 0.004), nob = deb.filter((d) => !d.okBank);
  const codes = Object.entries(R.codes).filter(([k]) => k !== 'CLEARED').map(([k, v]) => `${k} ×${v.n} ${money(v.amt)}`).join(', ');
  const lines = [`Daily cash report for ${fd(D)} (bank cut-off ${hhmm(s?.cutoff, '14:30')}).`, '', 'Money in',
    `• Cleared: ${money(S('cleared'))}`, `• Bounced: ${money(S('ret'))}${codes ? ` (${codes})` : ''}`, `• Still in process: ${money(S('inproc'))}`, '',
    `To initiate for ${fd(R.E)}`, `• ACH debits: ${money(S('debit'))} on ${deb.length} deal${deb.length === 1 ? '' : 's'}`, `• Draws to fund: ${money(S('credit'))} on ${cr.length} deal${cr.length === 1 ? '' : 's'}`,
    `• Net expected: ${money(Math.round((S('debit') - S('credit')) * 100) / 100)}`,
    ...(deb.length ? ['', 'Debits by deal', ...deb.map((d) => `• ${d.dealId} ${d.name}: ${money(d.debit)}${d.past + d.fees > 0.004 ? ` (incl. ${money(Math.round((d.past + d.fees) * 100) / 100)} past due/fees)` : ''}`)] : []),
    ...(nob.length ? ['', `No bank account on file, can't be debited: ${nob.map((d) => d.dealId).join(', ')}`] : []),
    '', 'Open the report to export it to Excel and initiate the debits.'];
  const r = await notifyStaff(`Daily cash report ${fd(D)}: in ${money(S('cleared'))}, bounced ${money(S('ret'))}, to debit ${money(S('debit'))}`, lines, `${SITE}/admin/accounting?tab=daily`, 'Open the daily cash report');
  return `${deb.length} debits, ${r.sent ? 'sent' : 'not sent: ' + r.why}`;
}

export const JOBS = { sameday: sameDayEmail, daily: dailyEmail };

// Called every 10 minutes on weekdays: runs each job once, after its time and before its cut-off, on business days.
export async function runDue(sb) {
  const { date: D, hm } = nyNow();
  if (!isBiz(d2n(D))) return { D, hm, ran: [], why: 'not a business day' };
  const { data: s } = await sb.from('ach_settings').select('*').eq('id', 1).maybeSingle();
  if (s && s.jobs_on === false) return { D, hm, ran: [], why: 'turned off' };
  const ran = [];
  // bounce emails: any Return Item report loaded today or yesterday and not sent yet, from the bounce time on
  if (hm >= hhmm(s?.bounce_run, '08:30') && hm < '18:00') {
    const since = new Date(Date.now() - 36 * 3600e3).toISOString();
    const { data: q } = await sb.from('bounce_queue').select('*').is('sent_at', null).gte('loaded_at', since);
    for (const r of q || []) {
      const { data: claimed } = await sb.from('bounce_queue').update({ sent_at: new Date().toISOString(), result: 'sending' }).eq('report_key', r.report_key).is('sent_at', null).select('report_key');
      if (!claimed?.length) continue; // another check got it
      let out; try { const x = await deliverBounces(sb, { reportDate: r.report_date || D, rows: r.rows }); out = x.sent ? `sent to ${x.to.length} (${x.underwriters} underwriter${x.underwriters === 1 ? '' : 's'})` : 'not sent: ' + x.why; } catch (e) { out = 'failed: ' + e.message; }
      await sb.from('bounce_queue').update({ result: out.slice(0, 300) }).eq('report_key', r.report_key);
      const { error } = await sb.from('job_runs').insert({ job: 'bounces', run_date: D, result: out.slice(0, 300) });
      if (error) await sb.from('job_runs').update({ result: out.slice(0, 300), ran_at: new Date().toISOString() }).eq('job', 'bounces').eq('run_date', D);
      ran.push(['bounces', out]);
    }
  }
  const plan = [['sameday', hhmm(s?.sameday_run, '10:30'), hhmm(s?.sameday_cutoff, '11:30')], ['daily', hhmm(s?.daily_run, '14:00'), '18:00']];
  for (const [job, at, until] of plan) {
    if (hm < at || hm >= until) continue;
    const { error } = await sb.from('job_runs').insert({ job, run_date: D });
    if (error) continue; // already ran today
    let result; try { result = await JOBS[job](sb, D, s); } catch (e) { result = 'failed: ' + e.message; }
    await sb.from('job_runs').update({ result: String(result).slice(0, 300) }).eq('job', job).eq('run_date', D);
    ran.push([job, result]);
  }
  return { D, hm, ran };
}

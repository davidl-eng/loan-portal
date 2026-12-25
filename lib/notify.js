import 'server-only';
import { supabaseAdmin } from '@/lib/supabase/admin';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Emails accounting and underwriting (plus any extra addresses in ACH settings) about a customer request.
// Sends through Resend's API with RESEND_API_KEY from Vercel's settings. Never throws: a failed email must not lose the request.
export async function notifyStaff(subject, lines, link, linkText = 'Open the account in the portal') {
  try {
    const key = process.env.RESEND_API_KEY, admin = supabaseAdmin();
    if (!key || !admin) return { sent: false, why: 'email not set up' };
    const [{ data: staff }, { data: s }] = await Promise.all([admin.from('profiles').select('email,role').in('role', ['accounting', 'underwriting']).eq('no_auto_email', false),
      admin.from('ach_settings').select('notify_emails').eq('id', 1).maybeSingle()]);
    let to = (staff || []).map((p) => p.email).filter(Boolean);
    to.push(...String(s?.notify_emails || '').split(/[,;\s]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)));
    if (!to.length) { const { data: owners } = await admin.from('profiles').select('email').eq('role', 'owner'); to = (owners || []).map((p) => p.email).filter(Boolean); }
    to = [...new Set(to.map((e) => e.toLowerCase()))].slice(0, 40);
    if (!to.length) return { sent: false, why: 'no one to email' };
    const html = `<div style="font-family:Arial,sans-serif;color:#1b2430"><p>${lines.map(esc).join('<br>')}</p>${link ? `<p><a href="${esc(link)}">${esc(linkText)}</a></p>` : ''}<p style="color:#667085;font-size:12px">Sent by the Trueline Capital portal.</p></div>`;
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Trueline Capital Portal <portal@trueline.capital>', to, subject, html, text: lines.join('\n') + (link ? `\n\n${link}` : '') }) });
    return { sent: r.ok, why: r.ok ? '' : `email service said ${r.status}` };
  } catch (e) { return { sent: false, why: e.message }; }
}

// Debit instruction set: accounting and underwriting logins, the extra addresses in ACH settings, and the deal's underwriter.
// Who a deal change can be emailed to: accounting and underwriting logins, the addresses under Accounting -> ACH settings
// ("Also email these addresses"), and the deal's underwriter.
export async function instrRecipients(extra = []) {
  const admin = supabaseAdmin(); if (!admin) return [];
  const [{ data: staff }, { data: s }] = await Promise.all([admin.from('profiles').select('email,role').in('role', ['accounting', 'underwriting']).eq('no_auto_email', false),
    admin.from('ach_settings').select('notify_emails').eq('id', 1).maybeSingle()]);
  const ok = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
  const to = [...String(s?.notify_emails || '').split(/[,;\s]+/), ...extra.flatMap((e) => String(e || '').split(/[,;\s]+/)), ...(staff || []).map((p) => p.email)].filter((e) => e && ok(e));
  return [...new Set(to.map((e) => e.toLowerCase()))].slice(0, 40);
}

// only: the addresses ticked in the form (each must be one of the allowed recipients); none given = all of them
export async function emailInstructionSet({ subject, html, text, extra = [], only = null }) {
  try {
    const key = process.env.RESEND_API_KEY, admin = supabaseAdmin();
    if (!key || !admin) return { sent: false, why: 'email not set up (RESEND_API_KEY missing in Vercel)' };
    let to = await instrRecipients(extra);
    if (only) { const pick = new Set(only.map((e) => String(e).toLowerCase())); to = to.filter((e) => pick.has(e)); }
    if (!to.length) return { sent: false, why: only ? 'no one was ticked' : 'no one to email' };
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Trueline Capital Portal <portal@trueline.capital>', to, subject, html, text }) });
    return { sent: r.ok, n: to.length, why: r.ok ? '' : `email service said ${r.status}` };
  } catch (e) { return { sent: false, why: e.message }; }
}

// One email through Resend. Never throws.
export async function sendEmail({ to, subject, html, text }) {
  try {
    const key = process.env.RESEND_API_KEY;
    if (!key) return { sent: false, why: 'email not set up (RESEND_API_KEY missing in Vercel)' };
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Trueline Capital Portal <portal@trueline.capital>', to, subject, html, text }) });
    return { sent: r.ok, why: r.ok ? '' : `email service said ${r.status}` };
  } catch (e) { return { sent: false, why: e.message }; }
}
export { esc };

// Emails the given people (a client, signers). Never throws.
export async function emailPeople(list, subject, lines, link, linkText = 'Open the portal') {
  try {
    const key = process.env.RESEND_API_KEY; if (!key) return { sent: false, why: 'email not set up (RESEND_API_KEY missing in Vercel)' };
    const to = [...new Set((list || []).map((e) => String(e || '').trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))].slice(0, 20);
    if (!to.length) return { sent: false, why: 'no email address on file' };
    const html = `<div style="font-family:Arial,sans-serif;color:#1b2430"><p>${lines.map(esc).join('<br>')}</p>${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#1d4f9e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${esc(linkText)}</a></p>` : ''}<p style="color:#667085;font-size:12px">Trueline Capital</p></div>`;
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Trueline Capital <portal@trueline.capital>', to, subject, html, text: lines.join('\n') + (link ? `\n\n${link}` : '') }) });
    return { sent: r.ok, n: to.length, why: r.ok ? '' : `email service said ${r.status}` };
  } catch (e) { return { sent: false, why: e.message }; }
}

// Funding requests: accounting logins (not those with automatic emails off), the funding addresses in ACH settings,
// and whoever sent it. Never throws.
export async function notifyFunding({ subject, lines, link, cc }) {
  try {
    const key = process.env.RESEND_API_KEY, admin = supabaseAdmin();
    if (!key || !admin) return { sent: false, why: 'email not set up (RESEND_API_KEY missing in Vercel)' };
    const [{ data: staff }, { data: s }] = await Promise.all([admin.from('profiles').select('email').eq('role', 'accounting').eq('no_auto_email', false),
      admin.from('ach_settings').select('funding_emails').eq('id', 1).maybeSingle()]);
    const ok = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
    let to = [...(staff || []).map((p) => p.email), ...String(s?.funding_emails || '').split(/[,;\s]+/)].filter((e) => e && ok(e));
    if (!to.length) { const { data: owners } = await admin.from('profiles').select('email').eq('role', 'owner'); to = (owners || []).map((p) => p.email).filter(Boolean); }
    to = [...new Set(to.map((e) => e.toLowerCase()))].slice(0, 40);
    const c = cc && ok(cc) && !to.includes(cc.toLowerCase()) ? [cc.toLowerCase()] : [];
    if (!to.length) return { sent: false, why: 'no one to email' };
    const html = `<div style="font-family:Arial,sans-serif;color:#1b2430"><p>${lines.map((l) => (l === '' ? '' : esc(l))).join('<br>')}</p>${link ? `<p><a href="${esc(link)}" style="display:inline-block;background:#1d4f9e;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Open the funding queue</a></p>` : ''}<p style="color:#667085;font-size:12px">Sent by the Trueline portal.</p></div>`;
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Trueline Capital Portal <portal@trueline.capital>', to, ...(c.length ? { cc: c } : {}), subject, html, text: lines.join('\n') + (link ? `\n\n${link}` : '') }) });
    return { sent: r.ok, n: to.length, why: r.ok ? '' : `email service said ${r.status}` };
  } catch (e) { return { sent: false, why: e.message }; }
}

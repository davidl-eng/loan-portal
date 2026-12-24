'use server';
import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { whoami } from '@/lib/supabase/server';
import { notifyStaff } from '@/lib/notify';
import { headers } from 'next/headers';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { stampSignatures, sha256hex } from '@/lib/contracts.mjs';
import { createHash } from 'node:crypto';
import { loadOne } from '@/lib/data';
import { todayNY } from '@/lib/fmt';
import { drawConfirmation } from '@/lib/drawconfirm.mjs';
import { isDemoDeal } from '@/lib/plaidsample.mjs';

// Who is acting: the customer on their own deal, or the owner trying the customer screen on a DEMO deal
// (Customer view). Owner tests are saved like a customer's request, marked "(owner test)", and never allowed on a real deal.
async function actor(asId) {
  const { sb, profile } = await whoami();
  if (profile?.role === 'customer' && profile.account_id) return { sb, db: sb, profile, back: '/portal?', test: false };
  if (profile?.role === 'owner' && asId) {
    const r = await loadOne(sb, String(asId)), admin = supabaseAdmin();
    if (r && isDemoDeal(r.a) && admin) return { sb, db: admin, profile: { ...profile, account_id: r.a.id, email: `${profile.email} (owner test)` }, back: `/admin/view?id=${r.a.id}&`, test: true };
  }
  redirect('/');
}

async function tellStaff(sb, profile, subject, lines) {
  const { data: a } = await (supabaseAdmin() || sb).from('accounts').select('name,deal_id').eq('id', profile.account_id).single();
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
  await (notifyStaff(`${subject} · ${a?.deal_id || ''} ${a?.name || ''}`, [`${a?.name || 'A customer'} (${a?.deal_id || ''}):`, ...lines.filter(Boolean), `Requested by: ${profile.email || ''}`], `${site}/admin/accounts/${profile.account_id}`));
}

// Runs as the customer; the database only lets them add a pending request on their own account.
// The draw confirmation is rebuilt here from the deal (not taken from the browser) and saved with the request,
// with the typed name, login, time, IP, browser and a SHA-256 fingerprint of the exact text.
export async function requestDraw(x, y) {
  const [asId, fd] = y === undefined ? [null, x] : [x, y];
  const { sb, db, profile, back, test } = await actor(asId);
  const amount = Math.round(Number(String(fd.get('amount') || '').replace(/[$,\s]/g, '')) * 100) / 100;
  if (!(amount > 0)) redirect(back + 'err=Enter+an+amount');
  const name = String(fd.get('signer_name') || '').trim().slice(0, 100), title = String(fd.get('signer_title') || '').trim().slice(0, 80);
  if (fd.get('confirm') !== 'yes' || name.length < 3) redirect(back + 'err=' + encodeURIComponent('Type your name and tick the box to accept the confirmation.'));
  const r = await loadOne(sb, profile.account_id);
  if (!r || r.a.status !== 'active') redirect(back + 'err=' + encodeURIComponent('Draws are not available on this account right now.'));
  if (amount > r.c.available + 0.004) redirect(back + 'err=' + encodeURIComponent(`That is more than the $${r.c.available.toLocaleString('en-US', { minimumFractionDigits: 2 })} available.`));
  const today = todayNY(), doc = drawConfirmation(r.a, r.c, { amount, today, name, title });
  const h = await headers();
  const sha256 = createHash('sha256').update(JSON.stringify({ heading: doc.heading, intro: doc.intro, parts: doc.parts, ack: doc.ack, accept: doc.accept, footer: doc.footer || null })).digest('hex');
  const confirmation = { ...doc, signed: { name, title, email: profile.email, at: new Date().toISOString(), ip: (h.get('x-forwarded-for') || '').split(',')[0].trim() || null, ua: (h.get('user-agent') || '').slice(0, 300), sha256 } };
  const note = String(fd.get('note') || '').slice(0, 500) || null;
  const { error } = await db.from('requests').insert({ account_id: profile.account_id, kind: 'draw', amount, note, confirmation });
  const m = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2 });
  if (!error) after(() => tellStaff(sb, profile, `Draw request: ${m(amount)}`, [`Asked for a draw of ${m(amount)} (${doc.kind === 'mca' ? 'Draw Confirmation' : 'Loan Confirmation'} ${doc.number}).`,
    `Net funded ${m(doc.terms.net)} after ${m(doc.terms.fee + doc.terms.orig)} fees; adds ${m(doc.terms.pay)} ${doc.terms.freq}, new total ${m(doc.total)}.`,
    `Confirmation accepted by ${name}${title ? ', ' + title : ''}.`, note ? `Note: ${note}` : '']));
  redirect(back + new URLSearchParams(error ? { err: error.message } : { ok: `Request sent with your ${doc.kind === 'mca' ? 'draw confirmation' : 'loan confirmation'} ${doc.number}. Our team will review it and confirm.` }));
}

export async function requestPaydown(x, y) {
  const [asId, fd] = y === undefined ? [null, x] : [x, y];
  const { sb, db, profile, back, test } = await actor(asId);
  const amount = Number(fd.get('amount'));
  if (!(amount > 0)) redirect(back + 'err=Enter+an+amount');
  const effect = fd.get('effect') === 'shorten' ? 'keep the payment and finish sooner' : 'lower the weekly payment';
  const { error } = await db.from('requests').insert({ account_id: profile.account_id, kind: 'paydown', amount, target: String(fd.get('target') || 'prorata').slice(0, 64), note: 'Wants to ' + effect });
  if (!error) after(() => tellStaff(sb, profile, `Paydown request: $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`, [`Asked to pay down $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} and ${effect}.`]));
  redirect(back + new URLSearchParams(error ? { err: error.message } : { ok: 'Paydown request sent. We will confirm the amount and how to pay.' }));
}

const METHOD = { wire: 'will send a wire', ach_push: 'will send an ACH payment', ach_debit: 'asked us to debit their bank account by ACH' };
const PURPOSE = { scheduled: 'scheduled payment', pastdue: 'past-due amount', paydown: 'extra paydown', payoff: 'full payoff' };
// Customer tells us about a payment. Saved as a pending request; accounting and underwriting are emailed.
export async function requestPayment(x, y) {
  const [asId, fd] = y === undefined ? [null, x] : [x, y];
  const { sb, db, profile, back, test } = await actor(asId);
  const amount = Number(String(fd.get('amount') || '').replace(/[$,\s]/g, ''));
  const method = METHOD[fd.get('method')] ? fd.get('method') : null, purpose = PURPOSE[fd.get('purpose')] ? fd.get('purpose') : 'scheduled';
  const date = String(fd.get('date') || '');
  if (!(amount > 0) || !method || !/^\d{4}-\d{2}-\d{2}$/.test(date)) redirect(back + 'err=' + encodeURIComponent('Enter the amount, the date and how you are paying.'));
  if (fd.get('method') === 'ach_debit' && fd.get('authorize') !== 'yes') redirect(back + 'err=' + encodeURIComponent('Tick the box to authorize the debit.'));
  const note = String(fd.get('note') || '').slice(0, 500) || null, target = String(fd.get('target') || '').slice(0, 64) || null;
  const { error } = await db.from('requests').insert({ account_id: profile.account_id, kind: 'payment', amount, method, pay_date: date, purpose, target, note });
  if (error) redirect(back + 'err=' + encodeURIComponent(error.message));
  const { data: a } = await sb.from('accounts').select('name,deal_id').eq('id', profile.account_id).single();
  const money = '$' + amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const site = process.env.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
  after(() => notifyStaff(`Payment request: ${a?.deal_id || ''} ${a?.name || ''} ${money} (${method === 'wire' ? 'wire' : method === 'ach_push' ? 'ACH from client' : 'debit by ACH'})`,
    [`${a?.name || 'A customer'} (${a?.deal_id || ''}) ${METHOD[method]}.`, `Amount: ${money}`, `Date: ${date}`, `For: ${PURPOSE[purpose]}${target && target !== 'prorata' ? ' (one draw)' : ''}`, note ? `Note: ${note}` : '', `Requested by: ${profile.email || ''}`].filter(Boolean),
    `${site}/admin/accounts/${profile.account_id}`));
  redirect(back + new URLSearchParams({ ok: method === 'ach_debit' ? 'Debit request sent. We will confirm before the money is taken.' : 'Thanks. We have let our team know the payment is coming.' }));
}

// Client confirms a paydown offer we wrote up. Records how they'll pay, and a debit request if they want to be debited.
export async function acceptOffer(x, y) {
  const [asId, fd] = y === undefined ? [null, x] : [x, y];
  const { sb, db, profile, back, test } = await actor(asId);
  const how = METHOD[fd.get('method')] ? fd.get('method') : null, oid = String(fd.get('offer_id') || '');
  if (!how) redirect(back + 'err=' + encodeURIComponent('Choose how you will pay.'));
  if (how === 'ach_debit' && fd.get('authorize') !== 'yes') redirect(back + 'err=' + encodeURIComponent('Tick the box to authorize the debit.'));
  const { data: o } = await sb.from('offers').select('*').eq('id', oid).maybeSingle();
  if (!o) redirect(back + 'err=' + encodeURIComponent('That offer is no longer available.'));
  const { error } = test
    ? await db.from('offers').update({ status: 'accepted', accepted_at: new Date().toISOString(), accept_method: how, accepted_by: profile.email }).eq('id', oid).eq('account_id', profile.account_id).eq('status', 'offered')
    : await sb.rpc('accept_offer', { oid, how });
  if (error) redirect(back + 'err=' + encodeURIComponent(error.message));
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  await db.from('requests').insert({ account_id: profile.account_id, kind: 'payment', amount: Number(o.cash_amount), method: how, pay_date: o.pay_by && o.pay_by > today ? o.pay_by : today,
    purpose: 'paydown', target: o.target, note: `Confirmed paydown offer${Number(o.discount) > 0 ? ` with a $${Number(o.discount).toFixed(2)} discount` : ''}` });
  const m = (x) => '$' + Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  after(() => tellStaff(sb, profile, `Paydown offer confirmed: ${m(o.cash_amount)}`, [`Confirmed the paydown offer: pays ${m(o.cash_amount)}${o.pay_by ? ` by ${o.pay_by}` : ''}${Number(o.discount) > 0 ? `, discount ${m(o.discount)}` : ''}.`, `Paying by: ${METHOD[how].replace(/^asked us to /, '')}`]));
  redirect(back + new URLSearchParams({ ok: 'Thanks, your paydown is confirmed. We will apply the discount once your payment arrives.' }));
}

// The client signs a contract sent to them: typed name + consent. Recorded with time, IP and browser; the signed PDF
// (signatures stamped on, plus a signing record page) is saved on the deal.
export async function signContract(fd) {
  const { sb, profile, user } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const fail = (m) => redirect('/portal?' + new URLSearchParams({ err: m }) + '#sign');
  const cid = String(fd.get('contract_id') || ''), typed = String(fd.get('typed') || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (fd.get('consent') !== 'yes') fail('Tick the box to agree to sign electronically.');
  // the database only shows this login contracts sent to its own deal
  const { data: c } = await sb.from('contracts').select('*').eq('id', cid).maybeSingle();
  if (!c || !['sent', 'partly_signed'].includes(c.status)) fail('That contract is no longer waiting for a signature.');
  const me = String(profile.email || user.email || '').toLowerCase();
  const done = new Set((c.signatures || []).map((s) => s.slot));
  const open = (c.signers || []).map((s, i) => ({ ...s, slot: i })).filter((s) => !done.has(s.slot));
  const slot = open.find((s) => s.email && s.email.toLowerCase() === me) || open.find((s) => !s.email);
  if (!slot) fail(`This contract is set to be signed by ${open.map((s) => s.name).join(' and ') || 'someone else'}. Sign in with that person’s login.`);
  const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
  if (!typed || norm(typed) !== norm(slot.name)) fail(`Type your full name exactly as shown: ${slot.name}`);
  const admin = supabaseAdmin(); if (!admin) fail('Signing is not set up yet. Please contact us.');
  const h = await headers();
  const sig = { slot: slot.slot, name: slot.name, title: slot.title || '', email: me, typed, at: new Date().toISOString(),
    ip: (h.get('x-forwarded-for') || '').split(',')[0].trim() || h.get('x-real-ip') || '', ua: (h.get('user-agent') || '').slice(0, 300), user_id: user.id };
  const { data: file, error: de } = await admin.storage.from('deal-docs').download(c.file_path);
  if (de || !file) fail('Could not open the contract. Please try again.');
  const sigs = [...(c.signatures || []), sig].sort((x, y) => x.slot - y.slot);
  const { data: acc } = await admin.from('accounts').select('deal_id').eq('id', c.account_id).single();
  const bytes = await stampSignatures(new Uint8Array(await file.arrayBuffer()), c.kind, sigs, { title: c.title, dealId: acc?.deal_id || '', id: c.id, sha256: c.sha256, sentAt: c.sent_at, signMap: c.sign_map || null });
  const complete = sigs.length >= (c.signers || []).length;
  const path = `contracts/${c.account_id}/${c.id}-signed-${sigs.length}.pdf`;
  const up = await admin.storage.from('deal-docs').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (up.error) fail('Could not save your signature. Please try again.');
  const { error } = await admin.from('contracts').update({ signatures: sigs, signed_path: path, signed_sha256: await sha256hex(bytes), status: complete ? 'signed' : 'partly_signed', ...(complete ? { signed_at: sig.at } : {}) })
    .eq('id', c.id).in('status', ['sent', 'partly_signed']);
  if (error) fail(error.message);
  if (complete) await admin.from('account_docs').insert({ account_id: c.account_id, kind: 'agreement', file_path: path, file_name: `${c.title} (signed).pdf`.slice(0, 120), uploaded_by: 'Signed in portal' });
  after(() => tellStaff(sb, profile, `${complete ? 'Contract signed' : 'Contract partly signed'}: ${c.title}`, [`${slot.name} signed the ${c.title}.`, complete ? 'All signers have signed. The signed copy is saved under Documents on the deal.' : `Still waiting for: ${open.filter((s) => s.slot !== slot.slot).map((s) => s.name).join(', ')}.`]));
  redirect('/portal?' + new URLSearchParams({ ok: complete ? 'Thank you, the agreement is signed. You can download your signed copy below.' : 'Thank you, your signature is recorded. We are waiting for the other signer.' }) + '#sign');
}

// The merchant confirms new money underwriting sent them. The confirmation is filled in again with today's dates and the
// terms underwriting set, stamped like a draw request (name, login, time, IP, browser, fingerprint), and saved with the service
// key, after checking the request is this merchant's own, still pending and not yet confirmed.
export async function confirmDraw(fd) {
  const { sb, profile } = await whoami();
  if (profile?.role !== 'customer' || !profile.account_id) redirect('/');
  const rid = String(fd.get('request_id') || '');
  const name = String(fd.get('signer_name') || '').trim().slice(0, 100), title = String(fd.get('signer_title') || '').trim().slice(0, 80);
  if (fd.get('confirm') !== 'yes' || name.length < 3) redirect('/portal?err=' + encodeURIComponent('Type your name and tick the box to confirm.'));
  const { data: req } = await sb.from('requests').select('id,account_id,amount,status,confirmation').eq('id', rid).eq('account_id', profile.account_id).maybeSingle();
  if (!req || req.status !== 'pending' || !req.confirmation?.offer || req.confirmation.signed) redirect('/portal?err=' + encodeURIComponent('That offer is no longer waiting for you.'));
  const r = await loadOne(sb, profile.account_id);
  const amount = Number(req.amount), avail = r.c.available;
  if (amount > avail + 0.004) redirect('/portal?err=' + encodeURIComponent('That amount is more than is available now. Contact us.'));
  const doc = drawConfirmation(r.a, r.c, { amount, today: todayNY(), name, title, over: req.confirmation.offer.over || {} });
  const h = await headers();
  const sha256 = createHash('sha256').update(JSON.stringify({ heading: doc.heading, intro: doc.intro, parts: doc.parts, ack: doc.ack, accept: doc.accept, footer: doc.footer || null })).digest('hex');
  const confirmation = { ...doc, offer: req.confirmation.offer, signed: { name, title, email: profile.email, at: new Date().toISOString(), ip: (h.get('x-forwarded-for') || '').split(',')[0].trim() || null, ua: (h.get('user-agent') || '').slice(0, 300), sha256 } };
  const { error } = await supabaseAdmin().from('requests').update({ confirmation }).eq('id', req.id).eq('account_id', profile.account_id).eq('status', 'pending');
  const m = (n) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2 });
  if (!error) after(() => tellStaff(sb, profile, `New money confirmed: ${m(amount)}`, [`Confirmed the ${m(amount)} ${doc.kind === 'mca' ? 'draw' : 'loan'} you sent (${doc.kind === 'mca' ? 'Draw Confirmation' : 'Loan Confirmation'} ${doc.number}).`,
    `Accepted by ${name}${title ? ', ' + title : ''}. Approve it under Customer requests, then record the draw.`]));
  redirect('/portal?' + new URLSearchParams(error ? { err: error.message } : { ok: `Confirmed. Our team will fund it and let you know.` }));
}

// The client answers a renewal / more-funding offer: interested or not now. Underwriting is told either way.
export async function respondRenewal(x, y) {
  const [asId, fd] = y === undefined ? [null, x] : [x, y];
  const { sb, db, profile, back, test } = await actor(asId);
  const oid = String(fd.get('offer_id') || ''), answer = fd.get('answer') === 'interested' ? 'interested' : 'declined';
  const { data: o } = await sb.from('renewal_offers').select('*').eq('id', oid).maybeSingle();
  if (!o) redirect(back + 'err=' + encodeURIComponent('That offer is no longer available.'));
  const { error } = test
    ? await db.from('renewal_offers').update({ status: answer, responded_at: new Date().toISOString(), responded_by: profile.email }).eq('id', oid).eq('account_id', profile.account_id)
    : await sb.rpc('respond_renewal', { oid, answer });
  if (error) redirect(back + 'err=' + encodeURIComponent(error.message));
  const m = (v) => '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  after(() => tellStaff(sb, profile, answer === 'interested' ? 'Client wants the renewal' : 'Client passed on the renewal',
    [answer === 'interested' ? 'Is interested in more funding.' : 'Said not right now to the more-funding offer.', o.amount ? `Offer: ${m(o.amount)}, ${o.payments} payments of ${m(o.pay_amount)}, they receive ${m(o.net)}.` : 'Offer: eligible for more funding (no terms given).']));
  redirect(back + new URLSearchParams({ ok: answer === 'interested' ? 'Thanks! We’ve let our team know and will be in touch shortly.' : 'No problem. The offer stays here until it expires if you change your mind.' }));
}

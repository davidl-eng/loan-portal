'use server';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { staffOnly } from '../guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { ROLE_LABELS } from '@/lib/config';

const back = (q) => redirect('/admin/people?' + new URLSearchParams(q));
// The record a login is tied to: its account (customer), syndicator or broker. Nothing for staff.
function links(fd, role) {
  const l = { account_id: role === 'customer' ? fd.get('account_id') || null : null, syndicator_id: role === 'syndicator' ? fd.get('syndicator_id') || null : null, broker_id: role === 'broker' ? fd.get('broker_id') || null : null };
  if (role === 'customer' && !l.account_id) back({ err: 'Choose the account this customer can see' });
  if (role === 'syndicator' && !l.syndicator_id) back({ err: 'Choose which syndicator this login is for' });
  if (role === 'broker' && !l.broker_id) back({ err: 'Choose which broker this login is for' });
  return l;
}

async function ownerOnly() {
  const w = await staffOnly();
  if (w.profile.role !== 'owner') redirect('/admin');
  return w;
}

export async function invite(fd) {
  const { sb } = await ownerOnly();
  const email = String(fd.get('email') || '').trim().toLowerCase();
  const role = String(fd.get('role') || '');
  const full_name = String(fd.get('full_name') || '').trim() || null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back({ err: 'Enter a valid email' });
  if (!ROLE_LABELS[role]) back({ err: 'Choose a role' });
  // "+ New syndicator / broker": create the record on the Syndication page too, so both lists stay in step
  const lk = role + '_id';
  if (['syndicator', 'broker'].includes(role) && fd.get(lk) === 'new') {
    const { data: rec, error } = await sb.from(role + 's').insert({ name: full_name || email, contact: full_name, email }).select('id').single();
    if (error) back({ err: `Couldn't create the ${role}: ${error.message}` });
    fd.set(lk, rec.id);
  }
  const l = links(fd, role);
  const admin = supabaseAdmin();
  if (!admin) back({ err: 'Invitations are not switched on yet: the SUPABASE_SECRET_KEY setting is missing in Vercel.' });
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('host')}`;
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: origin + '/welcome' });
  if (error) back({ err: /already/i.test(error.message) ? 'That email already has a login. Change its access in the list below.' : error.message });
  // Set access as the owner (not with the full-access key), so it is checked and audited like any other change.
  const { error: e2 } = await sb.from('profiles').update({ role, ...l, full_name }).eq('id', data.user.id);
  if (e2) back({ err: 'Invite sent, but access was not set: ' + e2.message });
  back({ ok: `Invitation sent to ${email} as ${ROLE_LABELS[role]}.` });
}

export async function setAccess(fd) {
  const { sb, user } = await ownerOnly();
  const id = fd.get('profile_id');
  const role = fd.get('role') || null;
  if (role && !ROLE_LABELS[role]) back({ err: 'Unknown role' });
  if (id === user.id && role !== 'owner') back({ err: 'You cannot remove your own owner access.' });
  const l = role ? links(fd, role) : { account_id: null, syndicator_id: null, broker_id: null };
  const { error } = await sb.from('profiles').update({ role, ...l }).eq('id', id);
  if (error) back({ err: error.message });
  back({ ok: role ? 'Access updated' : 'Access removed. That login can no longer see anything.' });
}

// Sends a fresh link: a new invitation if they never finished setting up, otherwise a password-reset link.
export async function resendLink(fd) {
  const { sb } = await ownerOnly();
  const { data: p } = await sb.from('profiles').select('email').eq('id', fd.get('profile_id')).single();
  if (!p?.email) back({ err: 'Login not found' });
  const admin = supabaseAdmin();
  if (!admin) back({ err: 'The SUPABASE_SECRET_KEY setting is missing in Vercel.' });
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('host')}`;
  const inv = await admin.auth.admin.inviteUserByEmail(p.email, { redirectTo: origin + '/welcome' });
  if (!inv.error) back({ ok: `New invitation sent to ${p.email}. The link is good for 24 hours.` });
  const rec = await admin.auth.resetPasswordForEmail(p.email, { redirectTo: origin + '/welcome' });
  if (rec.error) back({ err: rec.error.message });
  back({ ok: `Login link sent to ${p.email}. The link is good for 24 hours.` });
}

// Makes a login link without emailing it, so you can text it or send it from your own email when a
// merchant's spam filter holds our emails. Same 24-hour, one-time link as the emailed one.
export async function inviteLink(profileId) {
  try {
    const { sb } = await ownerOnly();
    const { data: p } = await sb.from('profiles').select('email').eq('id', profileId).single();
    if (!p?.email) return { error: 'Login not found' };
    const admin = supabaseAdmin();
    if (!admin) return { error: 'The SUPABASE_SECRET_KEY setting is missing in Vercel.' };
    const h = await headers();
    const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('host')}`;
    let type = 'invite', r = await admin.auth.admin.generateLink({ type: 'invite', email: p.email, options: { redirectTo: origin + '/welcome' } });
    if (r.error) { type = 'recovery'; r = await admin.auth.admin.generateLink({ type: 'recovery', email: p.email, options: { redirectTo: origin + '/welcome' } }); }
    if (r.error) return { error: r.error.message };
    const th = r.data?.properties?.hashed_token;
    if (!th) return { error: 'No link came back. Try again.' };
    return { link: `${origin}/welcome?token_hash=${encodeURIComponent(th)}&type=${type}`, email: p.email };
  } catch (e) { return { error: String(e?.message || e).includes('NEXT_REDIRECT') ? 'Only owners can make login links.' : String(e?.message || e) }; }
}

// Deletes a login entirely (owner only). If the login is named on records (it approved, created or sent something),
// the database keeps it for the audit trail: then all access is removed instead and the email can't sign in to anything.
export async function deleteLogin(fd) {
  const { user } = await ownerOnly();
  const id = String(fd.get('profile_id') || '');
  if (!id || id === user.id) back({ err: 'You cannot delete your own login.' });
  const admin = supabaseAdmin(); if (!admin) back({ err: 'The server key is missing in Vercel (SUPABASE_SECRET_KEY).' });
  const { data: p } = await admin.from('profiles').select('email').eq('id', id).maybeSingle();
  const { error } = await admin.auth.admin.deleteUser(id);
  if (!error) back({ ok: `Login deleted${p?.email ? ` (${p.email})` : ''}.` });
  await admin.from('profiles').update({ role: null, account_id: null, syndicator_id: null, broker_id: null }).eq('id', id);
  await admin.auth.admin.updateUserById(id, { ban_duration: '876000h' });
  back({ ok: `${p?.email || 'That login'} is named on records in the portal (for the audit trail), so it was disabled instead: all access removed and it can no longer sign in.` });
}

// Which products and brands a staff login (accounting, underwriting, servicing) can see. None ticked = everything.
export async function setScope(fd) {
  const { sb } = await ownerOnly();
  const id = fd.get('profile_id');
  const products = fd.getAll('products').filter((x) => ['loc', 'mca'].includes(x));
  const brands = fd.getAll('brands').map(String).filter((x) => /^[a-z0-9-]{1,40}$/.test(x));
  const { data: p } = await sb.from('profiles').select('role').eq('id', id).maybeSingle();
  if (!p || !['accounting', 'underwriting', 'servicing'].includes(p.role)) back({ err: 'Product and brand limits apply to accounting, underwriting and servicing logins only (owners see everything).' });
  const { error } = await sb.from('profiles').update({ scope_products: products.length && products.length < 2 ? products : null, scope_brands: brands.length ? brands : null, no_auto_email: !!fd.get('no_auto_email') }).eq('id', id);
  back(error ? { err: error.message } : { ok: `Saved: sees ${products.length === 1 ? (products[0] === 'mca' ? 'MCA only' : 'line of credit only') : 'both products'}, ${brands.length ? brands.length + ' brand' + (brands.length === 1 ? '' : 's') : 'all brands'}.` });
}

'use server';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { staffOnly } from '../guard';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { ROLE_LABELS } from '@/lib/config';

const back = (q) => redirect('/admin/people?' + new URLSearchParams(q));

async function ownerOnly() {
  const w = await staffOnly();
  if (w.profile.role !== 'owner') redirect('/admin');
  return w;
}

export async function invite(fd) {
  const { sb } = await ownerOnly();
  const email = String(fd.get('email') || '').trim().toLowerCase();
  const role = String(fd.get('role') || '');
  const account_id = role === 'customer' ? fd.get('account_id') || null : null;
  const full_name = String(fd.get('full_name') || '').trim() || null;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) back({ err: 'Enter a valid email' });
  if (!ROLE_LABELS[role]) back({ err: 'Choose a role' });
  if (role === 'customer' && !account_id) back({ err: 'Choose the account this customer can see' });
  const admin = supabaseAdmin();
  if (!admin) back({ err: 'Invitations are not switched on yet: the SUPABASE_SECRET_KEY setting is missing in Vercel.' });
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('host')}`;
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: origin + '/welcome' });
  if (error) back({ err: /already/i.test(error.message) ? 'That email already has a login. Change its access in the list below.' : error.message });
  // Set access as the owner (not with the full-access key), so it is checked and audited like any other change.
  const { error: e2 } = await sb.from('profiles').update({ role, account_id, full_name }).eq('id', data.user.id);
  if (e2) back({ err: 'Invite sent, but access was not set: ' + e2.message });
  back({ ok: `Invitation sent to ${email} as ${ROLE_LABELS[role]}.` });
}

export async function setAccess(fd) {
  const { sb, user } = await ownerOnly();
  const id = fd.get('profile_id');
  const role = fd.get('role') || null;
  if (role && !ROLE_LABELS[role]) back({ err: 'Unknown role' });
  if (id === user.id && role !== 'owner') back({ err: 'You cannot remove your own owner access.' });
  const account_id = role === 'customer' ? fd.get('account_id') || null : null;
  if (role === 'customer' && !account_id) back({ err: 'Choose the account this customer can see' });
  const { error } = await sb.from('profiles').update({ role, account_id }).eq('id', id);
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

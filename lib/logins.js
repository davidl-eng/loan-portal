import 'server-only';
import { headers } from 'next/headers';
import { supabaseAdmin } from '@/lib/supabase/admin';

// Gives an email a portal login with a role, tied to its record (account, syndicator or broker). Sends an invitation for a
// new email; an existing login with no access (or the same role) is re-pointed instead. Staff logins are never changed here.
// sb must be the signed-in owner's client: access is set as the owner so it's checked and audited like any other change.
export async function giveLogin(sb, { email, role, links, full_name }) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { err: 'a valid email is needed for a login' };
  const admin = supabaseAdmin(); if (!admin) return { err: 'logins are not switched on (SUPABASE_SECRET_KEY is missing in Vercel)' };
  const row = { role, account_id: null, syndicator_id: null, broker_id: null, ...links };
  const { data: ex } = await admin.from('profiles').select('id,role').eq('email', email).maybeSingle();
  if (ex) {
    if (ex.role && ex.role !== role) return { err: `${email} already has a login as ${ex.role}; change it on the People page` };
    const { error } = await sb.from('profiles').update({ ...row, ...(full_name ? { full_name } : {}) }).eq('id', ex.id);
    return error ? { err: error.message } : { ok: `existing login ${email} linked` };
  }
  const h = await headers(); const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('host')}`;
  const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { redirectTo: origin + '/welcome' });
  if (error) return { err: error.message };
  const { error: e2 } = await sb.from('profiles').update({ ...row, full_name: full_name || null }).eq('id', data.user.id);
  return e2 ? { err: 'invitation sent, but access was not set: ' + e2.message } : { ok: `login invitation sent to ${email}` };
}

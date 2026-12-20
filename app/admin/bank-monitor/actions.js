'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { staffOnly } from '../guard';
import { DEFAULT_RULES } from '@/lib/bankalerts.mjs';

const go = (fd, m) => {
  const back = String(fd.get('back') || '/admin/bank-monitor');
  const safe = back.startsWith('/admin/') ? back : '/admin/bank-monitor';
  const [path, hash] = safe.split('#');
  redirect(`${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams(m)}${hash ? '#' + hash : ''}`);
};

// Monitoring options: which alerts are on, and their thresholds.
export async function saveMonitorRules(fd) {
  const w = await staffOnly();
  if (!['owner', 'accounting', 'underwriting'].includes(w.profile?.role)) go(fd, { err: 'Only owner, accounting or underwriting can change the monitoring options.' });
  const rules = {};
  for (const [k, d] of Object.entries(DEFAULT_RULES)) {
    rules[k] = { on: fd.get(`${k}.on`) === 'on' };
    for (const f of Object.keys(d)) if (f !== 'on') {
      const v = Number(String(fd.get(`${k}.${f}`) ?? '').replace(/[$,%\s]/g, ''));
      if (!Number.isFinite(v) || v < 0) go(fd, { err: 'Each threshold must be a number of 0 or more.' });
      rules[k][f] = v;
    }
  }
  const { error } = await w.sb.from('monitor_rules').update({ rules, updated_at: new Date().toISOString(), updated_by: w.user.email }).eq('id', 1);
  revalidatePath('/admin/bank-monitor');
  go(fd, error ? { err: error.message } : { ok: 'Monitoring options saved.' });
}

// Mark an alert reviewed (with a note), or put it back. Kept as a log: nothing is edited or deleted.
export async function reviewAlert(fd) {
  const w = await staffOnly();
  const action = fd.get('action') === 'reopened' ? 'reopened' : 'reviewed';
  const note = String(fd.get('note') || '').trim().slice(0, 500) || null;
  const { error } = await w.sb.from('bank_alert_reviews').insert({ account_id: fd.get('account_id'), alert_key: String(fd.get('alert_key')).slice(0, 200), action, note, created_by: w.user.id, created_by_email: w.user.email });
  revalidatePath('/admin/bank-monitor');
  go(fd, error ? { err: error.message } : { ok: action === 'reviewed' ? 'Alert marked reviewed.' : 'Alert put back on the list.' });
}

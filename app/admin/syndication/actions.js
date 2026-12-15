'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { staffOnly } from '../guard';

// Owners, accounting and underwriting manage syndicators, brokers and deal shares (the database enforces the same).
async function syndOnly() {
  const w = await staffOnly();
  if (!['owner', 'accounting', 'underwriting'].includes(w.profile.role)) redirect('/admin');
  return w;
}
const pct = (v) => { const x = Number(String(v ?? '').replace(/[%,\s]/g, '')); return Number.isFinite(x) ? x / 100 : NaN; };
const txt = (fd, k) => String(fd.get(k) || '').trim() || null;
const toPage = (tab, m) => redirect(`/admin/syndication?${new URLSearchParams({ tab, ...m })}`);
const toDeal = (id, m) => redirect(`/admin/accounts/${id}?${new URLSearchParams(m)}#syndication`);

export async function saveSyndicator(fd) {
  const { sb } = await syndOnly();
  const id = fd.get('id'); const row = { name: txt(fd, 'name'), contact: txt(fd, 'contact'), email: txt(fd, 'email'), phone: txt(fd, 'phone'),
    fee_pct: pct(fd.get('fee_pct') || 0), shares_comm: fd.get('shares_comm') === 'yes', active: fd.get('active') !== 'no' };
  if (!row.name || !(row.fee_pct >= 0 && row.fee_pct < 1)) toPage('syndicators', { err: 'Name and a servicing fee between 0% and 100% are required' });
  const r = id ? await sb.from('syndicators').update(row).eq('id', id) : await sb.from('syndicators').insert(row);
  if (r.error) toPage('syndicators', { err: r.error.message });
  revalidatePath('/admin/syndication'); toPage('syndicators', { ok: `Saved ${row.name}` });
}

export async function saveBroker(fd) {
  const { sb } = await syndOnly();
  const id = fd.get('id'); const row = { name: txt(fd, 'name'), contact: txt(fd, 'contact'), email: txt(fd, 'email'), phone: txt(fd, 'phone'),
    upfront_pct: pct(fd.get('upfront_pct') || 0), trailing_pct: pct(fd.get('trailing_pct') || 0), active: fd.get('active') !== 'no' };
  if (!row.name || !(row.upfront_pct >= 0 && row.upfront_pct < 1) || !(row.trailing_pct >= 0 && row.trailing_pct < 1)) toPage('brokers', { err: 'Name and commission rates between 0% and 100% are required' });
  const r = id ? await sb.from('brokers').update(row).eq('id', id) : await sb.from('brokers').insert(row);
  if (r.error) toPage('brokers', { err: r.error.message });
  revalidatePath('/admin/syndication'); toPage('brokers', { ok: `Saved ${row.name}` });
}

// The deal's broker, and this deal's commission rates if they differ from the broker's standard ones (blank = standard).
export async function setDealBroker(fd) {
  const { sb } = await syndOnly();
  const id = fd.get('account_id'); const bid = fd.get('broker_id') || null;
  const o = (k) => (String(fd.get(k) || '').trim() === '' ? null : pct(fd.get(k)));
  const row = { broker_id: bid, broker_upfront_pct: bid ? o('upfront') : null, broker_trailing_pct: bid ? o('trailing') : null };
  if ([row.broker_upfront_pct, row.broker_trailing_pct].some((v) => v != null && !(v >= 0 && v < 1))) toDeal(id, { err: 'Commission rates must be between 0% and 100%' });
  const r = await sb.from('accounts').update(row).eq('id', id);
  if (r.error) toDeal(id, { err: r.error.message });
  revalidatePath(`/admin/accounts/${id}`); toDeal(id, { ok: 'Broker saved' });
}

// Adds a syndicator's share of the whole line (every draw, including future ones) or of one draw. Total on any draw can't pass 100%.
export async function addParticipation(fd) {
  const { sb } = await syndOnly();
  const id = fd.get('account_id'); const drawId = fd.get('draw_id') || null; const sid = fd.get('syndicator_id'); const share = pct(fd.get('share'));
  if (!sid || !(share > 0 && share <= 1)) toDeal(id, { err: 'Pick a syndicator and a share between 0% and 100%' });
  const [{ data: parts }, { data: draws }] = await Promise.all([sb.from('participations').select('draw_id, share_pct').eq('account_id', id), sb.from('draws').select('id').eq('account_id', id)]);
  const on = (did) => (parts || []).filter((p) => !p.draw_id || p.draw_id === did).reduce((s, p) => s + Number(p.share_pct), 0);
  const affected = drawId ? [drawId] : (draws || []).map((d) => d.id);
  const lineOnly = (parts || []).filter((p) => !p.draw_id).reduce((s, p) => s + Number(p.share_pct), 0);
  if (affected.some((d) => on(d) + share > 1.000001) || (!drawId && lineOnly + share > 1.000001)) toDeal(id, { err: 'That would put more than 100% of a draw with syndicators' });
  const r = await sb.from('participations').insert({ account_id: id, draw_id: drawId, syndicator_id: sid, share_pct: share });
  if (r.error) toDeal(id, { err: r.error.message });
  revalidatePath(`/admin/accounts/${id}`); toDeal(id, { ok: 'Syndicator added' });
}

export async function removeParticipation(fd) {
  const { sb } = await syndOnly();
  const id = fd.get('account_id');
  const r = await sb.from('participations').delete().eq('id', fd.get('participation_id')).eq('account_id', id);
  if (r.error) toDeal(id, { err: r.error.message });
  revalidatePath(`/admin/accounts/${id}`); toDeal(id, { ok: 'Syndicator removed' });
}

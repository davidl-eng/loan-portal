'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { staffOnly } from '../guard';
import { loadAll } from '@/lib/data';
import { syndicationRows, payoutsFor } from '@/lib/syndication.mjs';
import { giveLogin } from '@/lib/logins';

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

// Back to the partner page the form came from (only pages inside the admin area).
function goBack(fd) { const b = String(fd.get('back') || ''); if (b.startsWith('/admin/syndication/partner?')) redirect(b + '&ok=' + encodeURIComponent('Saved')); }

// After saving a syndicator or broker: give it a portal login if asked (owners only, like the People page).
async function loginFor(sb, profile, fd, kind, id, row) {
  if (fd.get('login') !== 'yes') return '';
  if (profile.role !== 'owner') return ' Only an owner can create logins; ask one to send it from the People page.';
  const r = await giveLogin(sb, { email: row.email, role: kind, links: { [kind + '_id']: id }, full_name: row.contact || row.name });
  return r.ok ? ` ${r.ok[0].toUpperCase() + r.ok.slice(1)}.` : ` No login: ${r.err}.`;
}

export async function saveSyndicator(fd) {
  const { sb, profile } = await syndOnly();
  const id = fd.get('id'); const row = { name: txt(fd, 'name'), contact: txt(fd, 'contact'), email: txt(fd, 'email'), phone: txt(fd, 'phone'),
    fee_pct: pct(fd.get('fee_pct') || 0), shares_comm: fd.get('shares_comm') === 'yes', active: fd.get('active') !== 'no',
    return_type: fd.get('return_type') === 'fixed_rate' ? 'fixed_rate' : 'deal_share', return_rate: fd.get('return_rate') ? pct(fd.get('return_rate')) : null,
    pay_freq: ['monthly', 'quarterly'].includes(fd.get('pay_freq')) ? fd.get('pay_freq') : 'weekly', mgmt_fee_pct: pct(fd.get('mgmt_fee_pct') || 0),
    capital_commitment: fd.get('capital_commitment') ? money2(fd.get('capital_commitment')) : null, capital_date: isDate(fd.get('capital_date')) ? fd.get('capital_date') : null,
    funding_account_id: fd.get('funding_account_id') || null, payout_method: ['wire', 'check'].includes(fd.get('payout_method')) ? fd.get('payout_method') : 'ach', profile_notes: txt(fd, 'profile_notes') };
  if (row.return_type === 'fixed_rate' && !(row.return_rate > 0)) toPage('syndicators', { err: 'A fixed-rate investor needs an annual rate' });
  if (!row.name || !(row.fee_pct >= 0 && row.fee_pct < 1)) toPage('syndicators', { err: 'Name and a servicing fee between 0% and 100% are required' });
  const r = id ? await sb.from('syndicators').update(row).eq('id', id).select('id').single() : await sb.from('syndicators').insert(row).select('id').single();
  if (r.error) toPage('syndicators', { err: r.error.message });
  const extra = await loginFor(sb, profile, fd, 'syndicator', r.data.id, row);
  revalidatePath('/admin/syndication'); revalidatePath('/admin/people');
  goBack(fd);
  toPage('syndicators', { ok: `Saved ${row.name}.${extra}` });
}

export async function saveBroker(fd) {
  const { sb, profile } = await syndOnly();
  const id = fd.get('id'); const row = { name: txt(fd, 'name'), contact: txt(fd, 'contact'), email: txt(fd, 'email'), phone: txt(fd, 'phone'),
    upfront_pct: pct(fd.get('upfront_pct') || 0), trailing_pct: pct(fd.get('trailing_pct') || 0), active: fd.get('active') !== 'no',
    payout_method: ['wire', 'check'].includes(fd.get('payout_method')) ? fd.get('payout_method') : 'ach' };
  if (!row.name || !(row.upfront_pct >= 0 && row.upfront_pct < 1) || !(row.trailing_pct >= 0 && row.trailing_pct < 1)) toPage('brokers', { err: 'Name and commission rates between 0% and 100% are required' });
  const r = id ? await sb.from('brokers').update(row).eq('id', id).select('id').single() : await sb.from('brokers').insert(row).select('id').single();
  if (r.error) toPage('brokers', { err: r.error.message });
  const extra = await loginFor(sb, profile, fd, 'broker', r.data.id, row);
  revalidatePath('/admin/syndication'); revalidatePath('/admin/people');
  goBack(fd);
  toPage('brokers', { ok: `Saved ${row.name}.${extra}` });
}

// Adds a broker to a deal: on the whole line (every draw, including future ones) or on one draw. Several brokers can be
// on a deal; a broker's draw row overrides its whole-line row on that draw. Blank rates = the broker's standard rates.
export async function addDealBroker(fd) {
  const { sb } = await syndOnly();
  const id = fd.get('account_id'), bid = fd.get('broker_id') || null, drawId = fd.get('draw_id') || null;
  const o = (k) => (String(fd.get(k) || '').trim() === '' ? null : pct(fd.get(k)));
  const row = { account_id: id, broker_id: bid, draw_id: drawId, upfront_pct: o('upfront'), trailing_pct: o('trailing'), on_limit: !drawId && fd.get('basis') === 'limit' };
  if (!bid) toDeal(id, { err: 'Pick a broker' });
  if ([row.upfront_pct, row.trailing_pct].some((v) => v != null && !(v >= 0 && v < 1))) toDeal(id, { err: 'Commission rates must be between 0% and 100%' });
  const r = await sb.from('deal_brokers').insert(row);
  if (r.error) toDeal(id, { err: /deal_brokers_one/.test(r.error.message) ? 'That broker is already on this deal for that line or draw. Remove it first to change its rates.' : r.error.message });
  revalidatePath(`/admin/accounts/${id}`); toDeal(id, { ok: 'Broker added' });
}

// Takes a broker off a deal (or off one draw). Refused once upfront commission was paid on a draw it covers:
// request a chargeback first, so the books still show why it was paid.
export async function removeDealBroker(fd) {
  const { sb } = await syndOnly();
  const id = fd.get('account_id');
  const { data: row } = await sb.from('deal_brokers').select('*').eq('id', fd.get('deal_broker_id')).eq('account_id', id).maybeSingle();
  if (!row) toDeal(id, { err: 'That broker is no longer on this deal' });
  const { data: draws } = await sb.from('draws').select('id').eq('account_id', id);
  const covered = row.draw_id ? [row.draw_id] : (draws || []).map((d) => d.id);
  if (covered.length) {
    const { data: paid } = await sb.from('broker_payments').select('amount,kind,status').eq('broker_id', row.broker_id).in('draw_id', covered);
    const net = (paid || []).reduce((t, p) => t + (p.kind === 'upfront' && p.status === 'done' ? Number(p.amount) : p.kind === 'chargeback' && p.status === 'approved' ? -Number(p.amount) : 0), 0);
    if (net > 0.004) toDeal(id, { err: `Upfront commission of $${net.toFixed(2)} was already paid to this broker on this deal. Request a chargeback under Syndication \u2192 Brokers first, then remove them.` });
  }
  const r = await sb.from('deal_brokers').delete().eq('id', row.id);
  if (r.error) toDeal(id, { err: r.error.message });
  revalidatePath(`/admin/accounts/${id}`); toDeal(id, { ok: 'Broker removed from the deal' });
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

// ---------- payouts, contributions, approvals, broker commissions ----------
const money2 = (v) => { const x = Number(String(v ?? '').replace(/[$,\s]/g, '')); return Number.isFinite(x) ? Math.round(x * 100) / 100 : NaN; };
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const who = (w) => `${w.user.email} (${w.profile.role})`;

export async function savePayouts(fd) {
  const w = await syndOnly(); const { sb } = w; const week = fd.get('week');
  if (!isDate(week)) toPage('payouts', { err: 'Pick the week-ending date' });
  const [list, { data: synds }, { data: brokers }, { data: parts }, { data: payouts }, { data: contributions }, { data: fees }, { data: settings }] = await Promise.all([
    loadAll(sb), sb.from('syndicators').select('*'), sb.from('brokers').select('*'), sb.from('participations').select('*'), sb.from('payouts').select('*'),
    sb.from('contribution_payments').select('*'), sb.from('float_fees').select('*').eq('status', 'approved'), sb.from('syndication_settings').select('*').eq('id', 1).maybeSingle()]);
  const cur = Object.fromEntries((payouts || []).filter((p) => p.week_ending === week).map((p) => [p.syndicator_id, p]));
  if (Object.values(cur).some((p) => p.status === 'paid')) toPage('payouts', { week, err: 'Some payouts for this week are already marked paid; delete the drafts you want to redo instead.' });
  const later = (payouts || []).some((p) => p.week_ending > week);
  if (later) toPage('payouts', { week, err: 'Payouts exist for a later week. Work weeks in order.' });
  const memo = {}; const rowsAt = (d) => (memo[d] ||= syndicationRows(list, parts || [], synds || [], brokers || [], d).rows);
  const rows = rowsAt(week);
  const usable = (fees || []).filter((f) => !f.payout_id || Object.values(cur).some((p) => p.id === f.payout_id)).map((f) => ({ ...f, payout_id: null }));
  const res = payoutsFor(week, rows, synds || [], { payouts: payouts || [], contributions: contributions || [], floatFees: usable, settings: settings || {}, rowsAt });
  let n = 0;
  for (const p of res) {
    if (p.net <= 0.004 && p.withheld <= 0.004 && p.floatFee <= 0.004 && p.mgmtFee <= 0.004) { if (cur[p.syndicatorId]) await sb.from('payouts').delete().eq('id', cur[p.syndicatorId].id); continue; }
    const row = { syndicator_id: p.syndicatorId, week_ending: week, earned: p.available, float_fee: p.floatFee, withheld: p.withheld, net: Math.max(0, p.net), status: 'draft',
      basis: p.basis, gross: p.period.gross, prin_share: p.period.prin, fin_share: p.period.fin, fee: p.period.fee, trailing_comm: p.period.trailing, carry: p.period.carry, mgmt_fee: p.mgmtFee, interest: p.interest,
      lines: rows.filter((r) => r.syndicatorId === p.syndicatorId).map((r) => ({ dealId: r.dealId, drawDate: r.drawDate, share: r.share, gross: r.gross, fee: r.fee, trailing: r.trailing, net: r.net })) };
    const { data, error } = await sb.from('payouts').upsert(row, { onConflict: 'syndicator_id,week_ending' }).select('id').single();
    if (error) toPage('payouts', { week, err: error.message });
    if (p.floatFee > 0) await sb.from('float_fees').update({ payout_id: data.id }).in('id', p.floatIds);
    n++;
  }
  revalidatePath('/admin/syndication'); toPage('payouts', { week, ok: `Saved ${n} payout${n === 1 ? '' : 's'} as drafts. Pay them, then mark each paid.` });
}

export async function markPayoutPaid(fd) {
  const { sb } = await syndOnly(); const week = fd.get('week'); const date = fd.get('paid_date');
  if (!isDate(date)) toPage('payouts', { week, err: 'Enter the date it was paid' });
  const { error } = await sb.from('payouts').update({ status: 'paid', paid_date: date, ref: txt(fd, 'ref') }).eq('id', fd.get('id')).eq('status', 'draft');
  if (error) toPage('payouts', { week, err: error.message });
  revalidatePath('/admin/syndication'); toPage('payouts', { week, ok: 'Marked paid' });
}

export async function deletePayout(fd) {
  const { sb } = await syndOnly(); const week = fd.get('week'); const id = fd.get('id');
  await sb.from('float_fees').update({ payout_id: null }).eq('payout_id', id);
  const { error } = await sb.from('payouts').delete().eq('id', id).eq('status', 'draft');
  if (error) toPage('payouts', { week, err: error.message });
  revalidatePath('/admin/syndication'); toPage('payouts', { week, ok: 'Draft deleted' });
}

export async function recordContribution(fd) {
  const { sb } = await syndOnly(); const amt = money2(fd.get('amount')); const date = fd.get('pay_date');
  if (!fd.get('syndicator_id') || !(amt > 0) || !isDate(date)) toPage('contributions', { err: 'Pick the syndicator, the amount received and the date' });
  const { error } = await sb.from('contribution_payments').insert({ syndicator_id: fd.get('syndicator_id'), amount: amt, pay_date: date, ref: txt(fd, 'ref'), note: txt(fd, 'note'),
    kind: fd.get('kind') === 'return_of_capital' ? 'return_of_capital' : 'capital', funding_account_id: fd.get('funding_account_id') || null });
  if (error) toPage('contributions', { err: error.message });
  revalidatePath('/admin/syndication'); toPage('contributions', { ok: 'Contribution recorded' });
}

export async function saveSyndSettings(fd) {
  const { sb } = await syndOnly();
  const row = { withhold: fd.get('withhold') === 'yes', float_rate: pct(fd.get('float_rate') || 0), grace_days: Number(fd.get('grace_days') || 0), updated_at: new Date().toISOString() };
  if (!(row.float_rate >= 0 && row.float_rate < 5) || !(row.grace_days >= 0)) toPage('contributions', { err: 'Check the float rate and grace days' });
  const { error } = await sb.from('syndication_settings').update(row).eq('id', 1);
  if (error) toPage('contributions', { err: error.message });
  toPage('contributions', { ok: 'Settings saved' });
}

// Float fees and broker chargebacks are only requested here; nothing is charged until an owner, accounting or underwriting approves.
export async function requestFloatFee(fd) {
  const w = await syndOnly(); const amt = money2(fd.get('amount'));
  if (!fd.get('syndicator_id') || !(amt > 0)) toPage('contributions', { err: 'Enter the float fee amount' });
  const { error } = await w.sb.from('float_fees').insert({ syndicator_id: fd.get('syndicator_id'), amount: amt, as_of: new Date().toISOString().slice(0, 10), note: txt(fd, 'note'), requested_by: who(w) });
  if (error) toPage('contributions', { err: error.message });
  toPage('approvals', { ok: 'Float fee sent for approval' });
}

export async function requestChargeback(fd) {
  const w = await syndOnly(); const amt = money2(fd.get('amount'));
  if (!fd.get('broker_id') || !fd.get('draw_id') || !(amt > 0) || !txt(fd, 'note')) toPage('brokers', { broker: fd.get('broker_id'), err: 'Enter the amount and the reason for the chargeback' });
  const { error } = await w.sb.from('broker_payments').insert({ broker_id: fd.get('broker_id'), draw_id: fd.get('draw_id'), kind: 'chargeback', amount: amt, status: 'pending', note: txt(fd, 'note'), requested_by: who(w) });
  if (error) toPage('brokers', { broker: fd.get('broker_id'), err: error.message });
  toPage('approvals', { ok: 'Chargeback sent for approval' });
}

export async function decide(fd) {
  const w = await syndOnly(); const kind = fd.get('kind'); const yes = fd.get('decision') === 'approve';
  const stamp = { decided_by: who(w), decided_at: new Date().toISOString(), decision_note: txt(fd, 'decision_note') };
  const r = kind === 'float'
    ? await w.sb.from('float_fees').update({ ...stamp, status: yes ? 'approved' : 'waived' }).eq('id', fd.get('id')).eq('status', 'pending')
    : await w.sb.from('broker_payments').update({ ...stamp, status: yes ? 'approved' : 'rejected', pay_date: yes ? new Date().toISOString().slice(0, 10) : null }).eq('id', fd.get('id')).eq('status', 'pending');
  if (r.error) toPage('approvals', { err: r.error.message });
  revalidatePath('/admin/syndication'); revalidatePath('/admin');
  toPage('approvals', { ok: yes ? 'Approved' : kind === 'float' ? 'Waived' : 'Rejected' });
}

export async function payBroker(fd) {
  const { sb } = await syndOnly(); const amt = money2(fd.get('amount')); const date = fd.get('pay_date'); const kind = fd.get('kind') === 'trailing' ? 'trailing' : 'upfront';
  const b = fd.get('broker_id');
  if (!(amt > 0) || !isDate(date)) toPage('brokers', { broker: b, err: 'Enter the amount and date paid' });
  const { error } = await sb.from('broker_payments').insert({ broker_id: b, kind, draw_id: kind === 'upfront' ? fd.get('draw_id') : null, amount: amt, pay_date: date, ref: txt(fd, 'ref') });
  if (error) toPage('brokers', { broker: b, err: error.message });
  revalidatePath('/admin/syndication'); toPage('brokers', { broker: b, ok: 'Payment recorded' });
}

// Delete a syndicator or broker (owner only). Refused once money has moved (paid payouts, capital contributions,
// commission payments): those stay for the books, so mark it inactive instead. Deal shares, draft payouts,
// pending float fees, bank details and documents go with it; their logins lose access.
export async function deletePartner(fd) {
  const { sb, profile } = await syndOnly();
  const kind = fd.get('kind') === 'broker' ? 'broker' : 'syndicator', id = String(fd.get('id') || ''), tab = kind === 'broker' ? 'brokers' : 'syndicators';
  if (profile.role !== 'owner') toPage(tab, { err: 'Only an owner can delete a ' + kind });
  const { data: p } = await sb.from(kind === 'broker' ? 'brokers' : 'syndicators').select('id,name').eq('id', id).maybeSingle();
  if (!p) toPage(tab, { err: 'Not found' });
  const count = async (t, f) => { let q = sb.from(t).select('id', { count: 'exact', head: true }).eq(kind + '_id', id); if (f) q = f(q); return (await q).count || 0; };
  const blockers = kind === 'syndicator'
    ? [[await count('payouts', (q) => q.eq('status', 'paid')), 'paid payout'], [await count('contribution_payments'), 'capital contribution'], [await count('float_fees', (q) => q.eq('status', 'approved')), 'approved float fee']]
    : [[await count('broker_payments'), 'commission payment or chargeback']];
  const why = blockers.filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`);
  if (why.length) toPage(tab, { err: `${p.name} has ${why.join(' and ')} on record, so deleting would change the books. Use Edit and set it to inactive instead.` });
  const { data: docs } = await sb.from('partner_docs').select('file_path').eq(kind + '_id', id);
  if (docs?.length) await sb.storage.from('partner-docs').remove(docs.map((d) => d.file_path));
  const steps = kind === 'syndicator'
    ? [sb.from('payouts').delete().eq('syndicator_id', id), sb.from('float_fees').delete().eq('syndicator_id', id), sb.from('participations').delete().eq('syndicator_id', id)]
    : [];
  for (const s of steps) { const { error } = await s; if (error) toPage(tab, { err: error.message }); }
  await sb.from('profiles').update({ role: null }).eq(kind + '_id', id);
  const { error } = await sb.from(kind === 'broker' ? 'brokers' : 'syndicators').delete().eq('id', id);
  if (error) toPage(tab, { err: error.message });
  revalidatePath('/admin/syndication'); toPage(tab, { ok: `${p.name} deleted` });
}

// "Send login" from the syndicator / broker lists: invites the email on file.
export async function sendPartnerLogin(fd) {
  const { sb, profile } = await syndOnly();
  const kind = fd.get('kind') === 'broker' ? 'broker' : 'syndicator', tab = kind + 's';
  if (profile.role !== 'owner') toPage(tab, { err: 'Only an owner can create logins' });
  const { data: p } = await sb.from(tab).select('id,name,contact,email').eq('id', fd.get('id')).maybeSingle();
  if (!p) toPage(tab, { err: 'Not found' });
  if (!p.email) toPage(tab, { err: `Add an email for ${p.name} first (Edit)` });
  const r = await giveLogin(sb, { email: p.email, role: kind, links: { [kind + '_id']: p.id }, full_name: p.contact || p.name });
  revalidatePath('/admin/people');
  toPage(tab, r.ok ? { ok: `${p.name}: ${r.ok}` } : { err: `${p.name}: ${r.err}` });
}

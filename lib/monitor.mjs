// Portfolio bank monitor: one row per open deal, scored from what the portal knows today
// (bounces, past due, active deal changes). Bank columns (balance, deposits) fill in once Plaid is connected.
import { freqOf } from './engine.mjs';

const SERIOUS = new Set(['R02', 'R03', 'R04', 'R07', 'R08', 'R10', 'R16', 'R20', 'R29']); // closed, stopped, unauthorized, frozen
const NSF = new Set(['R01', 'R09']);
const back = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

export function monitorRow({ a, c }, today) {
  const since = back(today, 30), prior = back(today, 60);
  const ret = a.payments.filter((p) => p.status === 'returned' && !p.reversedOn);
  const when = (p) => p.retDate || p.date;
  const r30 = ret.filter((p) => when(p) >= since), rPrior = ret.filter((p) => when(p) >= prior && when(p) < since);
  const codes = r30.map((p) => String(p.retCode || '').toUpperCase().slice(0, 3));
  const nsf = codes.filter((x) => NSF.has(x)).length, serious = codes.filter((x) => SERIOUS.has(x));
  const changes = (a.changes || []).filter((x) => !x.end || x.end >= today);
  const perWeek = c.weeklyNow * (freqOf(a) === 'daily' ? 5 : 1);
  const why = [];
  if (serious.length) why.push(`${serious[0]} return – bank account may be closed or debits stopped`);
  if (c.dpd > 0 && c.pastDue > 0.004) why.push(`${c.dpd} days past due`);
  if (r30.length) why.push(`${r30.length} bounce${r30.length > 1 ? 's' : ''} in 30 days${rPrior.length ? ` (${rPrior.length} the 30 before)` : ''}`);
  if (changes.length) why.push(`${changes.length} active deal change${changes.length > 1 ? 's' : ''}`);
  const level = serious.length || r30.length >= 2 || c.dpd >= 7 ? 'look' : r30.length || c.dpd > 0 || changes.length ? 'watch' : 'ok';
  return { id: a.id, dealId: a.dealId, name: a.name, product: a.product, brand: a.brand, level, why,
    bounces: r30.length, nsf, pastDue: c.pastDue, dpd: c.dpd, perWeek, changes: changes.length, outstanding: c.payoff };
}

const RANK = { look: 0, watch: 1, ok: 2 };
export function monitor(list, today) {
  const rows = list.filter((r) => r.c.payoff > 0.004 && r.a.status !== 'closed').map((r) => monitorRow(r, today))
    .sort((x, y) => RANK[x.level] - RANK[y.level] || y.bounces - x.bounces || y.pastDue - x.pastDue);
  const n = (l) => rows.filter((r) => r.level === l).length;
  return { rows, counts: { look: n('look'), watch: n('watch'), ok: n('ok') } };
}

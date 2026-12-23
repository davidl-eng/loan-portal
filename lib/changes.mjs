// Turns the stored debit instructions (oldest first) into what the schedule uses: cancelled ones drop out, a "resume"
// ends every stop / amount change / account switch still running on its date (they end the day before), and a stop
// with no end date runs until it is resumed or cancelled.
const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
export const OPEN_STOP_DAYS = 730;
export function effectiveChanges(rows) {
  const gone = new Set(rows.filter((x) => x.kind === 'cancel').map((x) => x.cancels));
  const out = [];
  for (const x of rows) {
    if (x.kind === 'cancel' || gone.has(x.id)) continue;
    if (x.kind === 'resume') {
      for (const y of out) if (['skip', 'amount', 'account'].includes(y.kind) && y.start < x.start && (!y.end || y.end >= x.start)) { y.end = add(x.start, -1); y.resumed = x.start; }
      for (const y of out) if (['skip', 'amount', 'account'].includes(y.kind) && y.start >= x.start && !gone.has(y.id)) y.dropped = true;   // started on/after the resume date but entered earlier: resume wins
      out.push({ ...x });
      continue;
    }
    out.push({ ...x, end: x.kind === 'skip' && !x.end ? add(x.start, OPEN_STOP_DAYS) : x.end, openStop: x.kind === 'skip' && !x.end });
  }
  return out.filter((y) => !y.dropped);
}

// Stored instruction rows (any order) with the end dates the schedule actually uses: a later "resume" cuts earlier
// steps short, and steps it overrides drop out. Cancelled steps and the cancellations themselves are left out.
export function effectiveRows(rows) {
  const old = [...rows].sort((x, y) => (x.created_at < y.created_at ? -1 : x.created_at > y.created_at ? 1 : 0));
  const eff = Object.fromEntries(effectiveChanges(old.map((x) => ({ id: x.id, kind: x.kind, start: x.start_date, end: x.end_date, cancels: x.cancels }))).map((y) => [y.id, y]));
  return old.filter((x) => x.kind !== 'cancel' && eff[x.id]).map((x) => ({ ...x, end_date: eff[x.id].openStop ? null : eff[x.id].end ?? null }));
}

// Where instructions entered at different times both set the same payment date: two say what to debit (stop or change
// the amount), or two say which account. The schedule uses the one entered last; this lists them so someone can cancel
// the one that's wrong. dates: the deal's payment dates to check. Returns runs of dates with the same instructions.
export function conflicts(rows, dates) {
  const ef = effectiveRows(rows).filter((x) => x.kind !== 'resume');
  const covers = (x, d) => (x.kind === 'extra' ? x.start_date === d : d >= x.start_date && (!x.end_date || d <= x.end_date));
  const dims = (x) => (x.kind === 'skip' ? ['pay'] : x.kind === 'amount' ? ['pay', ...(x.bank_account_id ? ['acct'] : [])] : x.kind === 'account' ? ['acct'] : x.kind === 'extra' && x.bank_account_id ? [] : []);
  const out = [];
  const DS = [...new Set(dates)].sort();
  for (const [i, d] of DS.entries()) for (const dim of ['pay', 'acct']) {
    const on = ef.filter((x) => covers(x, d) && dims(x).includes(dim));
    if (new Set(on.map((x) => x.set_id || x.id)).size < 2) continue;
    const key = dim + '|' + on.map((x) => x.id).sort().join(','), last = out.filter((o) => o.dim === dim).at(-1);
    if (last && last.key === key && last.to === DS[i - 1]) { last.to = d; last.n++; } else out.push({ key, dim, from: d, to: d, n: 1, steps: on, wins: on.at(-1) });
  }
  return out.sort((x, y) => (x.from < y.from ? -1 : x.from > y.from ? 1 : 0));
}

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

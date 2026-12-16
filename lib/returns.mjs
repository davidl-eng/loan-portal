// Lender-side discount & return planner. Pure math over per-draw facts; nothing is saved.
// Per draw (from planInputs): amount, fee (draw + origination fee withheld), R = RTR still owed, F = finance charge in R,
// pmt = current payment, left = payments left, collected = cleared so far, ours = our share (1 - syndicated),
// commOurs = broker upfront we pay, trBear = trailing rate we bear on every $ collected, synFee = servicing fee we earn per $ collected.
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const DAY = 86400000, days = (a, b) => Math.max(1, (new Date(b) - new Date(a)) / DAY);
const addDays = (d, n) => new Date(new Date(d).getTime() + n * DAY).toISOString().slice(0, 10);

export function planInputs(a, c, { shares = {}, comm = {}, up = 0, tr = 0, synFee = {}, trShare = {}, collected = {} }, asOf) {
  return a.draws.map((d, i) => {
    const pd = c.perDraw[d.id], its = c.inst.filter((x) => x.drawId === d.id && x.due - x.pInt - x.pPrin > 0.004);
    const ours = Math.max(0, 1 - (shares[d.id] || 0));
    return { id: d.id, label: `Draw #${i + 1} (${d.date})`, date: d.date, amount: d.amount, fee: r2(pd.fee + pd.orig), R: pd.remaining, F: r2(pd.finDue),
      total: pd.total, prinOut: pd.out, term: d.term, rate: d.rate, pmt: pd.curPmt || (its[0] ? its[0].due : 0), left: its.length, endDate: pd.endDate, collected: collected[d.id] || 0, ours,
      commOurs: comm[d.id] ?? r2(d.amount * up), commFrac: trShare[d.id] ?? 1, trBear: tr * (trShare[d.id] ?? 1), synFee: synFee[d.id] || 0 };
  });
}

/* One scenario on one draw. disc = share of the unpaid finance charge waived (0..1). cash = what the client pays now
   (null = full payoff). effect: 'lower' keeps the payment count and lowers the payment; 'shorter' keeps the payment. */
export function scenario(d, { disc = 0, cash = null, effect = 'lower', asOf, freqDays = 7, payBy = null }) {
  const cost = d.R > 0 ? 1 - (disc * d.F) / d.R : 1;               // cash per $1 of RTR retired
  const payoff = r2(d.R * cost);
  const pay = cash == null ? payoff : Math.min(cash, payoff);
  const retired = cost > 0 ? Math.min(d.R, pay / cost) : d.R;
  const rem = r2(d.R - retired), remDisc = r2(rem * (1 - cost));     // the discount carries on the balance still owed
  const future = r2(rem - remDisc);
  let newPmt = 0, newLeft = 0;
  let end = payBy || asOf;
  if (future > 0.004) {
    if (effect === 'shorter' && d.pmt > 0) { newPmt = d.pmt; newLeft = Math.ceil(future / d.pmt - 1e-9); end = addDays(asOf, newLeft * freqDays); }
    else { newLeft = Math.max(1, d.left); newPmt = d.pmt > 0 && d.R > 0 ? r2(d.pmt * future / d.R) : r2(future / newLeft); end = d.endDate || addDays(asOf, newLeft * freqDays); } // same schedule, smaller payments
  }
  return { payoff, pay: r2(pay), retired: r2(retired), discGiven: r2(retired + rem - pay - future), future, newPmt, newLeft, end, ...ret(d, pay + future, end) };
}
// Our share only. Cash out = the full draw amount + broker upfront commission we pay. Cash back = the draw and
// origination fees kept at funding + collections (so far and still to come) - trailing commission + syndicator servicing fees.
export function ret(d, toCome, end) {
  const coll = d.collected + toCome;
  const out = r2(d.ours * d.amount + d.commOurs);
  const inn = r2(d.ours * d.fee + d.ours * coll + d.synFee * coll - d.trBear * coll);
  const yrs = days(d.date, end) / 365;
  return { out, inn, profit: r2(inn - out), multiple: out > 0 ? inn / out : 0, annual: out > 0 ? (inn / out - 1) / yrs : 0, yrs };
}
// Add up draws (line basis). Annual return uses the dollar-weighted time.
export function combine(list) {
  const out = r2(list.reduce((s, x) => s + x.out, 0)), inn = r2(list.reduce((s, x) => s + x.inn, 0));
  const yrs = out > 0 ? list.reduce((s, x) => s + x.yrs * x.out, 0) / out : 0;
  const sum = (k) => r2(list.reduce((s, x) => s + (x[k] || 0), 0));
  return { out, inn, profit: r2(inn - out), multiple: out > 0 ? inn / out : 0, annual: out > 0 && yrs > 0 ? (inn / out - 1) / yrs : 0, yrs,
    payoff: sum('payoff'), pay: sum('pay'), discGiven: sum('discGiven'), future: sum('future'), newPmt: sum('newPmt'), newLeft: Math.max(0, ...list.map((x) => x.newLeft || 0)) };
}
export const meets = (r, t) => (!t.minMultiple || r.multiple >= t.minMultiple - 1e-9) && (!t.minAnnual || r.annual >= t.minAnnual - 1e-9);
// Biggest discount (share of unpaid finance charge) that still meets the targets; run(disc) returns combined results.
export function maxDiscount(run, t) {
  if (!meets(run(0), t)) return null;
  if (meets(run(1), t)) return 1;
  let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (meets(run(m), t)) lo = m; else hi = m; }
  return lo;
}

/* Re-price: the draw's total repayment becomes amount x newFactor if it's paid off by payBy. Payments already made count
   toward it. Returns the share of the unpaid finance charge that this gives up (negative if the new factor is higher). */
export function repriceDisc(d, newFactor) {
  const paid = (d.total || 0) - d.R, payoff = Math.max(0, d.amount * newFactor - paid);
  return d.F > 0 ? (d.R - payoff) / d.F : 0;
}
export const factorOf = (d) => (d.amount > 0 && d.total ? d.total / d.amount : 0);
// Lowest new factor (same for every draw) that still meets the targets; run(f) returns combined results.
export function minFactor(run, t, hi) {
  if (!meets(run(hi), t)) return null;
  let lo = 1, h = hi; if (meets(run(lo), t)) return lo;
  for (let i = 0; i < 40; i++) { const m = (lo + h) / 2; if (meets(run(m), t)) h = m; else lo = m; }
  return h;
}

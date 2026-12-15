// Who funded what on each draw, and what each syndicator and broker has earned. Pure functions over engine output.
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

// Cleared collections applied to each draw (regular payments and paydowns), from the engine's allocations.
export function collectedByDraw(a, c, asOf) {
  const out = {};
  for (const p of a.payments) {
    if (p.status !== 'cleared' || (asOf && p.date > asOf)) continue;
    for (const x of c.alloc[p.id] || []) if (x.drawId && (x.k === 'int' || x.k === 'prin')) out[x.drawId] = r2((out[x.drawId] || 0) + x.amt);
  }
  return out;
}

export const brokerRates = (a, broker) => ({ up: a.brokerUp ?? (broker ? Number(broker.upfront_pct) : 0), tr: a.brokerTr ?? (broker ? Number(broker.trailing_pct) : 0) });

// Shares on one draw: whole-line participations plus those for this draw, summed per syndicator.
export function drawShares(accountId, drawId, parts) {
  const m = {};
  for (const p of parts) if (p.account_id === accountId && (!p.draw_id || p.draw_id === drawId)) m[p.syndicator_id] = (m[p.syndicator_id] || 0) + Number(p.share_pct);
  return m;
}

/* One row per draw per syndicator:
   contribution = share x draw amount, plus share x the broker's upfront commission when the syndicator shares commissions;
   gross = share x cleared collections on the draw; trailing = share x gross-collections x trailing rate (if sharing commissions);
   fee = syndicator's servicing fee x gross; net = gross - fee - trailing. */
export function syndicationRows(list, parts, syndicators, brokers, asOf) {
  const S = Object.fromEntries(syndicators.map((s) => [s.id, s])), B = Object.fromEntries(brokers.map((b) => [b.id, b]));
  const rows = [], draws = [];
  for (const { a, c } of list) {
    const col = collectedByDraw(a, c, asOf); const { up, tr } = brokerRates(a, B[a.brokerId]);
    for (const d of a.draws) {
      if (asOf && d.date > asOf) continue;
      const pd = c.perDraw[d.id]; const comm = a.brokerId ? r2(d.amount * up) : 0; const got = col[d.id] || 0;
      const shares = drawShares(a.id, d.id, parts); const tot = Object.values(shares).reduce((s, x) => s + x, 0);
      draws.push({ a, d, comm, trailing: a.brokerId ? r2(got * tr) : 0, collected: got, rtr: pd.total, outstanding: pd.remaining, synd: tot, ours: Math.max(0, 1 - tot), over: tot > 1.000001 });
      for (const [sid, sh] of Object.entries(shares)) {
        const s = S[sid]; if (!s) continue; const sc = s.shares_comm !== false;
        const gross = r2(got * sh), trailing = sc && a.brokerId ? r2(got * tr * sh) : 0, fee = r2(gross * Number(s.fee_pct || 0));
        rows.push({ syndicatorId: sid, syndicator: s.name, accountId: a.id, dealId: a.dealId, name: a.name, drawId: d.id, drawDate: d.date, drawAmt: d.amount, share: sh,
          funded: r2(d.amount * sh), commShare: sc ? r2(comm * sh) : 0, contribution: r2(d.amount * sh + (sc ? comm * sh : 0)), rtrShare: r2(pd.total * sh), outstanding: r2(pd.remaining * sh),
          gross, trailing, fee, net: r2(gross - fee - trailing), status: pd.status });
      }
    }
  }
  return { rows, draws };
}

export function totalsBy(rows, key) {
  const m = {};
  for (const r of rows) { const t = (m[r[key]] ||= { n: 0, funded: 0, commShare: 0, contribution: 0, rtrShare: 0, outstanding: 0, gross: 0, trailing: 0, fee: 0, net: 0 });
    t.n++; for (const k of ['funded', 'commShare', 'contribution', 'rtrShare', 'outstanding', 'gross', 'trailing', 'fee', 'net']) t[k] = r2(t[k] + r[k]); }
  return m;
}

const sum = (arr, f) => r2(arr.reduce((t, x) => t + Number(f(x) || 0), 0));

/* Weekly payout for each syndicator, worked out cumulatively so late returns claw back automatically:
   available = net earned through the week (gross - servicing fee - trailing) - everything already distributed
               (earlier payouts' net + float fee + withheld).
   contribution due = contributions on draws funded through the week - contributions received - amounts withheld before.
   Approved float fees not yet charged come out first, then (if withholding is on) the unpaid contribution, then the rest is paid.
   A negative available is owed back and carries forward to the next week. */
export function payoutsFor(weekEnding, rowsThrough, syndicators, { payouts = [], contributions = [], floatFees = [], settings = {} }) {
  const out = [];
  for (const s of syndicators) {
    const mine = rowsThrough.filter((r) => r.syndicatorId === s.id);
    const prior = payouts.filter((p) => p.syndicator_id === s.id && p.week_ending !== weekEnding);
    const earned = sum(mine, (r) => r.net);
    const distributed = sum(prior, (p) => Number(p.net) + Number(p.float_fee) + Number(p.withheld));
    const available = r2(earned - distributed);
    const contributionDue = Math.max(0, r2(sum(mine, (r) => r.contribution) - sum(contributions.filter((c) => c.syndicator_id === s.id), (c) => c.amount) - sum(prior, (p) => p.withheld)));
    const fees = floatFees.filter((f) => f.syndicator_id === s.id && f.status === 'approved' && !f.payout_id);
    const floatApproved = sum(fees, (f) => f.amount);
    const floatFee = r2(Math.min(floatApproved, Math.max(0, available)));
    const withheld = settings.withhold === false ? 0 : r2(Math.min(contributionDue, Math.max(0, available - floatFee)));
    const net = r2(available - floatFee - withheld);
    if (!mine.length && !prior.length && !contributionDue) continue;
    out.push({ syndicatorId: s.id, name: s.name, earned, distributed, available, contributionDue, floatApproved, floatFee, floatIds: fees.map((f) => f.id), withheld, net,
      thisWeek: { gross: sum(mine, (r) => r.gross), fee: sum(mine, (r) => r.fee), trailing: sum(mine, (r) => r.trailing) } });
  }
  return out;
}

// Suggested float fee for one week on an unpaid contribution: due x annual rate / 52.
export const suggestFloat = (due, rate) => r2(Math.max(0, due) * Number(rate || 0) / 52);

// Broker commissions per draw: upfront earned / paid / charged back, and trailing earned vs paid.
export function brokerLedger(draws, payments, brokerId) {
  const mine = draws.filter((d) => d.a.brokerId === brokerId);
  const ps = payments.filter((p) => p.broker_id === brokerId);
  const rows = mine.map((d) => { const pd = ps.filter((p) => p.draw_id === d.d.id);
    const paid = sum(pd.filter((p) => p.kind === 'upfront' && p.status === 'done'), (p) => p.amount), cb = sum(pd.filter((p) => p.kind === 'chargeback' && p.status === 'approved'), (p) => p.amount);
    return { ...d, paid, chargedBack: cb, pendingCb: pd.some((p) => p.kind === 'chargeback' && p.status === 'pending'), due: r2(d.comm - paid) }; });
  const trailingEarned = sum(mine, (d) => d.trailing), trailingPaid = sum(ps.filter((p) => p.kind === 'trailing' && p.status === 'done'), (p) => p.amount);
  return { rows, trailingEarned, trailingPaid, trailingDue: r2(trailingEarned - trailingPaid), upfrontDue: sum(rows, (r) => r.due), chargedBack: sum(rows, (r) => r.chargedBack) };
}

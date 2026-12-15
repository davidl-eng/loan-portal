// Who funded what on each draw, and what each syndicator and broker has earned. Pure functions over engine output.
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

// Cleared collections applied to each draw (regular payments and paydowns), from the engine's allocations.
export function collectedByDraw(a, c) {
  const out = {};
  for (const p of a.payments) {
    if (p.status !== 'cleared') continue;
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
export function syndicationRows(list, parts, syndicators, brokers) {
  const S = Object.fromEntries(syndicators.map((s) => [s.id, s])), B = Object.fromEntries(brokers.map((b) => [b.id, b]));
  const rows = [], draws = [];
  for (const { a, c } of list) {
    const col = collectedByDraw(a, c); const { up, tr } = brokerRates(a, B[a.brokerId]);
    for (const d of a.draws) {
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

// Who funded what on each draw, and what each syndicator and broker has earned. Pure functions over engine output.
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;

// Cleared collections applied to each draw (regular payments and paydowns), from the engine's allocations.
export function collectedByDraw(a, c, asOf) {
  const out = {};
  for (const p of a.payments) {
    if (p.status !== 'cleared' || p.method === 'Discount' || (asOf && p.date > asOf)) continue;   // a discount credit is not cash
    for (const x of c.alloc[p.id] || []) if (x.drawId && (x.k === 'int' || x.k === 'prin')) {
      const o = (out[x.drawId] ||= { tot: 0, prin: 0, fin: 0 }); o.tot = r2(o.tot + x.amt); o[x.k === 'prin' ? 'prin' : 'fin'] = r2(o[x.k === 'prin' ? 'prin' : 'fin'] + x.amt); }
  }
  return out;
}

/* Brokers on one draw: the deal's whole-line brokers plus any for this draw. A broker's draw row overrides its line row
   on that draw; different brokers add up. Blank rates fall back to the broker's standard rates. B = brokers by id. */
export function drawBrokers(a, drawId, B = {}) {
  const m = {};
  for (const x of a.brokers || []) if (!x.drawId) m[x.brokerId] = x;
  for (const x of a.brokers || []) if (x.drawId === drawId) m[x.brokerId] = x;
  return Object.values(m).map((x) => ({ brokerId: x.brokerId, rowId: x.id, perDraw: !!x.drawId, onLimit: !x.drawId && !!x.onLimit,
    up: x.up ?? Number(B[x.brokerId]?.upfront_pct || 0), tr: a.product === 'mca' ? 0 : x.tr ?? Number(B[x.brokerId]?.trailing_pct || 0) }));   // an MCA advance pays no trailing commission
}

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
    const col = collectedByDraw(a, c, asOf);
    // a broker paid on the line amount earns it once, with the line's first draw
    const firstDraw = [...a.draws].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))[0]?.id;
    for (const d of a.draws) {
      if (asOf && d.date > asOf) continue;
      const pd = c.perDraw[d.id]; const cd = col[d.id] || { tot: 0, prin: 0, fin: 0 }; const got = cd.tot;
      const brk = drawBrokers(a, d.id, B).map((b) => ({ ...b, comm: b.onLimit ? (d.id === firstDraw ? r2(Number(a.limit || 0) * b.up) : 0) : r2(d.amount * b.up), trailing: r2(got * b.tr) }));
      const comm = r2(brk.reduce((t, b) => t + b.comm, 0)), trailingAll = r2(brk.reduce((t, b) => t + b.trailing, 0));
      const shares = drawShares(a.id, d.id, parts); const tot = Object.values(shares).reduce((s, x) => s + x, 0);
      draws.push({ a, d, comm, trailing: trailingAll, brokers: brk, collected: got, rtr: pd.total, outstanding: pd.remaining, synd: tot, ours: Math.max(0, 1 - tot), over: tot > 1.000001 });
      for (const [sid, sh] of Object.entries(shares)) {
        const s = S[sid]; if (!s) continue; const sc = s.shares_comm !== false;
        const gross = r2(got * sh), grossPrin = r2(cd.prin * sh), grossFin = r2(gross - grossPrin), trailing = sc ? r2(trailingAll * sh) : 0, fee = r2(gross * Number(s.fee_pct || 0));
        rows.push({ syndicatorId: sid, syndicator: s.name, accountId: a.id, dealId: a.dealId, name: a.name, drawId: d.id, drawDate: d.date, drawAmt: d.amount, share: sh,
          funded: r2(d.amount * sh), commShare: sc ? r2(comm * sh) : 0, contribution: r2(d.amount * sh + (sc ? comm * sh : 0)), rtrShare: r2(pd.total * sh), outstanding: r2(pd.remaining * sh),
          gross, grossPrin, grossFin, trailing, fee, net: r2(gross - fee - trailing), status: pd.status });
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

export const PPY = { weekly: 52, monthly: 12, quarterly: 4 };
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// Is a payment due in the week ending `week`? Weekly always; monthly / quarterly when a month / quarter ends inside the week.
export function isPayWeek(week, freq) {
  if (!freq || freq === 'weekly') return true;
  for (let k = 0; k < 7; k++) { const d = addDays(week, -k), next = addDays(d, 1);
    if (next.slice(8) === '01' && (freq === 'monthly' || ['01', '04', '07', '10'].includes(next.slice(5, 7)))) return true; }
  return false;
}
// Capital a syndicator has in, as of a date: capital received less capital returned.
export const capitalOf = (sid, contributions, asOf) => sum(contributions.filter((c) => c.syndicator_id === sid && (!asOf || !c.pay_date || c.pay_date <= asOf)), (c) => (c.kind === 'return_of_capital' ? -1 : 1) * Number(c.amount));

/* Payout for each syndicator for the week ending `weekEnding`.
   Deal share: worked out cumulatively so late returns claw back automatically:
     available = net earned through the week (gross - servicing fee - trailing) - everything already distributed
                 (earlier payouts' net + float fee + management fee + withheld).
     Approved float fees come out first, then the management fee (annual % of capital, per pay period), then (if withholding is on)
     unpaid contributions; the rest is paid. Negative available is owed back and carries forward.
   Fixed rate: capital x annual rate per pay period, less the management fee. Monthly / quarterly payees are only paid in a week
   that contains a month / quarter end.
   rowsAt(date) gives syndication rows through a date, for the period amounts the general ledger needs. */
export function payoutsFor(weekEnding, rowsThrough, syndicators, { payouts = [], contributions = [], floatFees = [], settings = {}, rowsAt } = {}) {
  const out = [];
  for (const s of syndicators) {
    const freq = s.pay_freq || 'weekly', ppy = PPY[freq] || 52, due = isPayWeek(weekEnding, freq);
    const prior = payouts.filter((p) => p.syndicator_id === s.id && p.week_ending < weekEnding);
    const cap = capitalOf(s.id, contributions, weekEnding);
    const mgmtFee = due ? r2(Math.max(0, cap) * Number(s.mgmt_fee_pct || 0) / ppy) : 0;
    if (s.return_type === 'fixed_rate') {
      if (!due || cap <= 0) continue;
      const interest = r2(cap * Number(s.return_rate || 0) / ppy);
      out.push({ syndicatorId: s.id, name: s.name, basis: 'fixed_rate', capital: cap, interest, mgmtFee, floatFee: 0, floatIds: [], withheld: 0, contributionDue: 0, earned: interest,
        distributed: sum(prior, (p) => p.net), available: interest, net: r2(interest - mgmtFee), period: { gross: 0, prin: 0, fin: 0, fee: 0, trailing: 0, carry: 0 }, thisWeek: { gross: 0, fee: 0, trailing: 0 } });
      continue;
    }
    const mine = rowsThrough.filter((r) => r.syndicatorId === s.id);
    const earned = sum(mine, (r) => r.net);
    const distributed = sum(prior, (p) => Number(p.net) + Number(p.float_fee) + Number(p.withheld) + Number(p.mgmt_fee || 0));
    const available = r2(earned - distributed);
    const contributionDue = Math.max(0, r2(sum(mine, (r) => r.contribution) - cap - sum(prior, (p) => p.withheld)));
    if (!mine.length && !prior.length && !contributionDue) continue;
    // period amounts: through this week less through the last payout
    const last = prior.reduce((m, p) => (p.week_ending > m ? p.week_ending : m), '');
    const before = last && rowsAt ? rowsAt(last).filter((r) => r.syndicatorId === s.id) : [];
    const per = (k) => r2(sum(mine, (r) => r[k]) - sum(before, (r) => r[k]));
    const period = { gross: per('gross'), prin: per('grossPrin'), fin: per('grossFin'), fee: per('fee'), trailing: per('trailing') };
    period.carry = r2(available - (period.gross - period.fee - period.trailing));
    const fees = floatFees.filter((f) => f.syndicator_id === s.id && f.status === 'approved' && !f.payout_id);
    const floatApproved = sum(fees, (f) => f.amount);
    const floatFee = due ? r2(Math.min(floatApproved, Math.max(0, available))) : 0;
    const mg = r2(Math.min(mgmtFee, Math.max(0, available - floatFee)));
    const withheld = !due || settings.withhold === false ? 0 : r2(Math.min(contributionDue, Math.max(0, available - floatFee - mg)));
    const net = due ? r2(available - floatFee - mg - withheld) : 0;
    out.push({ syndicatorId: s.id, name: s.name, basis: 'deal_share', due, capital: cap, earned, distributed, available, contributionDue, floatApproved, floatFee, floatIds: fees.map((f) => f.id), mgmtFee: mg, interest: 0, withheld, net, period,
      thisWeek: { gross: period.gross, fee: period.fee, trailing: period.trailing } });
  }
  return out;
}

// Suggested float fee for one week on an unpaid contribution: due x annual rate / 52.
export const suggestFloat = (due, rate) => r2(Math.max(0, due) * Number(rate || 0) / 52);

// Broker commissions per draw: upfront earned / paid / charged back, and trailing earned vs paid.
export function brokerLedger(draws, payments, brokerId) {
  // this broker's own part of each draw it's on
  const mine = draws.flatMap((d) => { const b = (d.brokers || []).find((x) => x.brokerId === brokerId); return b ? [{ ...d, comm: b.comm, trailing: b.trailing, up: b.up, tr: b.tr }] : []; });
  const ps = payments.filter((p) => p.broker_id === brokerId);
  const rows = mine.map((d) => { const pd = ps.filter((p) => p.draw_id === d.d.id);
    const paid = sum(pd.filter((p) => p.kind === 'upfront' && p.status === 'done'), (p) => p.amount), cb = sum(pd.filter((p) => p.kind === 'chargeback' && p.status === 'approved'), (p) => p.amount);
    return { ...d, paid, chargedBack: cb, pendingCb: pd.some((p) => p.kind === 'chargeback' && p.status === 'pending'), due: r2(d.comm - paid) }; });
  const trailingEarned = sum(mine, (d) => d.trailing), trailingPaid = sum(ps.filter((p) => p.kind === 'trailing' && p.status === 'done'), (p) => p.amount);
  return { rows, trailingEarned, trailingPaid, trailingDue: r2(trailingEarned - trailingPaid), upfrontDue: sum(rows, (r) => r.due), chargedBack: sum(rows, (r) => r.chargedBack) };
}

/* General-ledger lines for syndicators and brokers. Account numbers are placeholders to map to your chart of accounts.
   Capital received: Dr cash (the funding account) / Cr 2400 syndicator capital. Returned: the reverse.
   Commission share a syndicator funds on a funded draw: Dr 2400 / Cr 5200 broker commission expense.
   Deal-share payout: Dr 2400 (their share of principal collected), Dr 5100 syndicator share of finance income;
     Cr 4300 servicing fees, 5200 (their share of trailing commission), 4310 float fees, 4320 management fees,
     2400 (amount withheld toward contributions owed), 2410 due to/from syndicators (carry from earlier weeks), cash (paid).
   Fixed-rate payout: Dr 5300 investor interest expense / Cr 4320 management fees, cash.
   Broker upfront and trailing paid: Dr 5200 / Cr cash. Approved chargeback: Dr 1310 broker chargebacks receivable / Cr 5200. */
export function partnerGl({ payouts = [], contributions = [], brokerPayments = [], commissionShares = [], synds = [], brokers = [], funding = [] }) {
  const L = []; const sN = Object.fromEntries(synds.map((x) => [x.id, x.name])), bN = Object.fromEntries(brokers.map((x) => [x.id, x.name]));
  const F = Object.fromEntries(funding.map((f) => [f.id, f]));
  const cash = (fid) => (F[fid] ? [F[fid].gl_code || '1000', 'Cash - ' + F[fid].name] : ['1000', 'Cash - operating']);
  const add = (date, who, type, ref, acc, nm, dr, cr) => { if (Math.abs(dr) > 0.004 || Math.abs(cr) > 0.004) L.push([date, who, type, ref || '', acc, nm, dr > 0 ? r2(dr) : 0, cr > 0 ? r2(cr) : 0]); };
  const synd = Object.fromEntries(synds.map((x) => [x.id, x]));
  for (const c of contributions) { const [a, n] = cash(c.funding_account_id); const amt = Number(c.amount); const who = sN[c.syndicator_id];
    if (c.kind === 'return_of_capital') { add(c.pay_date, who, 'Capital returned', c.ref, '2400', 'Syndicator capital', amt, 0); add(c.pay_date, who, 'Capital returned', c.ref, a, n, 0, amt); }
    else { add(c.pay_date, who, 'Capital received', c.ref, a, n, amt, 0); add(c.pay_date, who, 'Capital received', c.ref, '2400', 'Syndicator capital', 0, amt); } }
  for (const x of commissionShares) { add(x.date, x.who, 'Commission share funded', x.ref, '2400', 'Syndicator capital', x.amount, 0); add(x.date, x.who, 'Commission share funded', x.ref, '5200', 'Broker commission expense', 0, x.amount); }
  for (const p of payouts.filter((p) => p.status === 'paid')) {
    const who = sN[p.syndicator_id], d = p.paid_date || p.week_ending, ref = p.ref || p.trace; const [ca, cn] = cash(synd[p.syndicator_id]?.funding_account_id);
    if (p.basis === 'fixed_rate') { add(d, who, 'Investor payout', ref, '5300', 'Investor interest expense', Number(p.interest), 0); add(d, who, 'Investor payout', ref, '4320', 'Management fee income', 0, Number(p.mgmt_fee)); add(d, who, 'Investor payout', ref, ca, cn, 0, Number(p.net)); continue; }
    const t = 'Syndicator payout'; const carry = Number(p.carry);
    add(d, who, t, ref, '2400', 'Syndicator capital (principal returned)', Number(p.prin_share), 0);
    add(d, who, t, ref, '5100', 'Syndicator share of finance income', Number(p.fin_share), 0);
    if (carry > 0) add(d, who, t, ref, '2410', 'Due to / from syndicators', carry, 0);
    add(d, who, t, ref, '4300', 'Servicing fee income', 0, Number(p.fee));
    add(d, who, t, ref, '5200', 'Broker commission expense (syndicator share)', 0, Number(p.trailing_comm));
    add(d, who, t, ref, '4310', 'Float fee income', 0, Number(p.float_fee));
    add(d, who, t, ref, '4320', 'Management fee income', 0, Number(p.mgmt_fee));
    add(d, who, t, ref, '2400', 'Syndicator capital (contribution withheld)', 0, Number(p.withheld));
    if (carry < 0) add(d, who, t, ref, '2410', 'Due to / from syndicators', 0, -carry);
    add(d, who, t, ref, ca, cn, 0, Number(p.net));
  }
  for (const b of brokerPayments) { const who = bN[b.broker_id];
    if (b.kind === 'chargeback') { if (b.status === 'approved') { add(b.pay_date, who, 'Broker chargeback', b.note, '1310', 'Broker chargebacks receivable', Number(b.amount), 0); add(b.pay_date, who, 'Broker chargeback', b.note, '5200', 'Broker commission expense', 0, Number(b.amount)); } continue; }
    if (b.status !== 'done') continue;
    const t = b.kind === 'upfront' ? 'Broker upfront commission' : 'Broker trailing commission';
    add(b.pay_date, who, t, b.ref || b.trace, '5200', 'Broker commission expense', Number(b.amount), 0); add(b.pay_date, who, t, b.ref || b.trace, '1000', 'Cash - operating', 0, Number(b.amount)); }
  return L.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

/* One syndicator's ledger on one deal, for the investor page: their draws, then every collection split into their share,
   servicing fee and trailing commission, with payouts as withdrawals and a running balance. A payment that cleared and
   later bounced or was reversed shows once on its date and again, negative, on the day it was undone.
   payouts: this syndicator's paid payouts (lines are cumulative per draw through each week). */
export function investorLedger(a, c, parts, synd, B = {}, payouts = [], computeFn) {
  const shareOf = (drawId) => drawShares(a.id, drawId, parts)[synd.id] || 0;
  const trRate = (drawId) => drawBrokers(a, drawId, B).reduce((t, b) => t + b.tr, 0);
  const sc = synd.shares_comm !== false, feePct = Number(synd.fee_pct || 0);
  const col = collectedByDraw(a, c);
  const draws = a.draws.map((d, i) => { const sh = shareOf(d.id), pd = c.perDraw[d.id], got = col[d.id]?.tot || 0;
    return { id: d.id, n: i + 1, date: d.date, amount: d.amount, share: sh, funded: r2(d.amount * sh), payback: r2(pd.total * sh), collected: r2(got * sh), outstanding: r2(pd.remaining * sh) }; })
    .filter((x) => x.share > 0);
  const split = (al, sign) => { let deal = 0, gross = 0, trailing = 0;
    for (const x of al || []) if (x.drawId && (x.k === 'int' || x.k === 'prin')) { const sh = shareOf(x.drawId); deal += x.amt; gross += x.amt * sh; if (sc) trailing += x.amt * sh * trRate(x.drawId); }
    gross = r2(gross); const fee = r2(gross * feePct); trailing = r2(trailing);
    return { deal: r2(sign * deal), gross: r2(sign * gross), fee: r2(sign * fee), trailing: r2(sign * trailing), net: r2(sign * (gross - fee - trailing)) }; };
  const tx = [];
  for (const p of a.payments) {
    if (p.method === 'Discount') continue;
    if (p.status === 'cleared') { const s = split(c.alloc[p.id], 1); if (s.gross || s.deal) tx.push({ date: p.clearDate || p.date, what: p.kind === 'paydown' ? 'Paydown' : 'Payment', ref: p.ref || p.trace || '', ...s }); continue; }
    if ((p.status === 'returned' && p.clearDate) || p.status === 'reversed') {
      if (!computeFn) continue;
      const al = computeFn({ ...a, payments: a.payments.map((x) => (x.id === p.id ? { ...x, status: 'cleared' } : x)) }).alloc[p.id];
      const s = split(al, 1); if (!s.gross && !s.deal) continue;
      tx.push({ date: p.clearDate || p.date, what: p.kind === 'paydown' ? 'Paydown' : 'Payment', ref: p.ref || p.trace || '', ...s });
      const back = p.status === 'reversed' ? { date: p.reversedOn, what: 'Reversed' } : { date: p.retDate, what: `Returned ${p.retCode || ''}`.trim() };
      tx.push({ ...back, ref: p.ref || p.trace || '', ...split(al, -1) });
    }
  }
  // Payouts: this deal's part of each paid payout = its cumulative net in that payout less the previous one.
  let prev = 0;
  for (const po of [...payouts].filter((x) => x.status === 'paid').sort((x, y) => (x.week_ending < y.week_ending ? -1 : 1))) {
    const cum = r2((po.lines || []).filter((l) => l.dealId === a.dealId).reduce((t, l) => t + Number(l.net || 0), 0));
    const amt = r2(cum - prev); prev = cum;
    if (Math.abs(amt) > 0.004) tx.push({ date: po.paid_date || po.week_ending, what: `Payout, week ending ${po.week_ending}`, ref: po.ref || '', deal: 0, gross: 0, fee: 0, trailing: 0, net: 0, withdrawal: amt });
  }
  tx.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (x.withdrawal ? 1 : 0) - (y.withdrawal ? 1 : 0)));
  let bal = 0; for (const t of tx) { t.withdrawal ||= 0; bal = r2(bal + t.net - t.withdrawal); t.balance = bal; }
  const T = (k) => r2(tx.reduce((s, t) => s + (t[k] || 0), 0));
  const drawn = a.draws.reduce((s, d) => s + d.amount, 0), funded = r2(draws.reduce((s, d) => s + d.funded, 0));
  return { draws, tx, totals: { funded, pctOfLine: drawn > 0 ? funded / drawn : 0, payback: r2(draws.reduce((s, d) => s + d.payback, 0)), outstanding: r2(draws.reduce((s, d) => s + d.outstanding, 0)),
    deal: T('deal'), gross: T('gross'), fee: T('fee'), trailing: T('trailing'), net: T('net'), withdrawals: T('withdrawal'), balance: bal, feePct } };
}

// Pay day for syndicator payouts: Wednesday. Collections count through the Friday before; funds land the next business day.
export function payWeek(iso) {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + ((3 - d.getUTCDay() + 7) % 7)); // next Wednesday on/after
  const pay = d.toISOString().slice(0, 10);
  const f = new Date(pay + 'T12:00:00Z'); f.setUTCDate(f.getUTCDate() - 5);
  return { pay, weekEnding: f.toISOString().slice(0, 10) };
}

// One syndicator's net collections by deal for the period (through weekEnding less through their last payout).
export function payoutByDeal(rowsNow, rowsBefore, sid) {
  const m = {};
  const add = (r, sign) => { const t = (m[r.accountId] ||= { accountId: r.accountId, dealId: r.dealId, name: r.name, gross: 0, fee: 0, trailing: 0, net: 0 });
    for (const k of ['gross', 'fee', 'trailing', 'net']) t[k] = r2(t[k] + sign * Number(r[k] || 0)); };
  for (const r of rowsNow) if (r.syndicatorId === sid) add(r, 1);
  for (const r of rowsBefore) if (r.syndicatorId === sid) add(r, -1);
  return Object.values(m).filter((t) => Math.abs(t.gross) > 0.004 || Math.abs(t.net) > 0.004).sort((a, b) => String(a.dealId).localeCompare(String(b.dealId)));
}

// Bank alerts from a deal's bank data (Plaid's shape: daily balances + transactions). Pure; the same code runs on
// the sample data today and on real Plaid data later. Each rule can be turned off or tuned under Monitoring options.

export const DEFAULT_RULES = {
  newLender:   { on: true, days: 45 },          // a new lender's debit first seen in the last N days (stacking)
  newFunding:  { on: true, days: 45, min: 5000 }, // a funding deposit from a lender in the last N days
  revenueDrop: { on: true, pct: 30 },            // deposits last 30 days vs the 60 before, down at least pct %
  lowBalance:  { on: true, amount: 2500 },       // average balance over the last 7 days below amount
  balanceDrop: { on: true, pct: 50 },            // 7-day average balance vs the 90-day average, down at least pct %
  negDays:     { on: true, days: 3 },            // N or more days below zero in the last 30
  returns:     { on: true, count: 2 },           // N or more returned items in the last 30 days
  share:       { on: true, pct: 20 },            // our payments as a share of deposits at least pct %
};

export const RULE_TEXT = {
  newLender: 'New lender debit (took more MCA or financing)',
  newFunding: 'New funding deposit from a lender',
  revenueDrop: 'Drop in deposits (revenue)',
  lowBalance: 'Low balance',
  balanceDrop: 'Sharp drop in balance',
  negDays: 'Negative balance days',
  returns: 'Returned items (NSF)',
  share: 'Our payment is a high share of deposits',
};

// Names that look like a lender, for real bank data (the sample marks them itself)
export const LENDER_RE = /\b(ADVANCE|CAPITAL|FUNDING|FUNDERS?|LENDING|LENDER|LOANS?|FINANCIAL|FINANCE|CREDIT LINE|ONDECK|KABBAGE|BLUEVINE|FUNDBOX|PAYPAL WORKING|SQUARE CAPITAL|SHOPIFY CAPITAL|AMEX BUSINESS LOAN|MERCHANT CASH)\b/i;

export function mergeRules(saved) {
  const out = {};
  for (const [k, d] of Object.entries(DEFAULT_RULES)) out[k] = { ...d, ...((saved || {})[k] || {}) };
  return out;
}

const r2 = (x) => Math.round(x * 100) / 100;
const add = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const usd = (x) => (x < 0 ? '-$' : '$') + Math.abs(Math.round(x)).toLocaleString('en-US');
const short = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const clean = (n) => n.replace(/^ACH (DEBIT|CREDIT)\s+/, '').replace(/ \(other lender\)$/, '').replace(/\s+FUNDING$/, '').trim();

// b: { all: [{date, name, amount, ours, other, fin, dep, ret}], series: [{date, bal}], ourWeek, refreshed }
// Returns [{ key, rule, level: 'high'|'medium', title, detail }], highest first.
export function bankAlerts(b, rules = DEFAULT_RULES, today = b?.refreshed) {
  if (!b || !b.series?.length) return [];
  const R = mergeRules(rules), out = [];
  const tx = b.all || [], ser = b.series;
  const isOther = (t) => t.amount < 0 && !t.ours && (t.other || (LENDER_RE.test(t.name) && !/PAYROLL|RENT/i.test(t.name)));
  const isFunding = (t) => t.amount > 0 && !t.ours && (t.fin || (LENDER_RE.test(t.name) && /FUNDING|PROCEEDS|LOAN|ADVANCE/i.test(t.name) && !/CARD SETTLEMENT/i.test(t.name)));
  const isRevenue = (t) => t.amount > 0 && !t.ours && !t.ret && !isFunding(t) && (t.dep ?? true);
  const avgBal = (n) => { const xs = ser.slice(-n); return xs.reduce((s, x) => s + x.bal, 0) / (xs.length || 1); };

  if (R.newLender.on) {
    const first = {};
    for (const t of tx) if (isOther(t)) { const n = clean(t.name); if (!first[n] || t.date < first[n].date) first[n] = { date: t.date, amt: -t.amount }; }
    const per = {};
    for (const t of tx) if (isOther(t)) { const n = clean(t.name); (per[n] ||= []).push(t.date); }
    for (const [n, f] of Object.entries(first)) if (f.date >= add(today, -R.newLender.days)) {
      const ds = [...new Set(per[n])].sort(), gap = ds.length > 1 ? (Date.parse(ds.at(-1)) - Date.parse(ds[0])) / 864e5 / (ds.length - 1) : 7;
      const freq = gap <= 2 ? 'daily' : gap <= 9 ? 'weekly' : 'monthly';
      out.push({ key: `newLender:${n}`, rule: 'newLender', level: 'high', title: `New lender debit: ${n}`, detail: `${freq} ${usd(f.amt)} since ${short(f.date)} (${ds.length} debit${ds.length > 1 ? 's' : ''} so far)` });
    }
  }
  if (R.newFunding.on) {
    for (const t of tx) if (isFunding(t) && t.amount >= R.newFunding.min && t.date >= add(today, -R.newFunding.days))
      out.push({ key: `newFunding:${clean(t.name)}:${t.date}`, rule: 'newFunding', level: 'high', title: `Funding deposit from ${clean(t.name)}`, detail: `${usd(t.amount)} on ${short(t.date)}: looks like new financing` });
  }
  const rev = (from, to) => tx.filter((t) => isRevenue(t) && t.date >= from && t.date <= to).reduce((s, t) => s + t.amount, 0);
  const last30 = rev(add(today, -29), today), prior = rev(add(today, -89), add(today, -30)) / 2;
  if (R.revenueDrop.on && prior > 0) {
    // the last 30 days, and the last 14 (a sudden drop shows there first), each against the 60 days before
    const last14 = rev(add(today, -13), today), p14 = prior * 14 / 30;
    const d30 = (1 - last30 / prior) * 100, d14 = (1 - last14 / p14) * 100;
    const [drop, detail] = d14 > d30 + 5 ? [d14, `${usd(last14)} in the last 14 days vs ${usd(p14)} for 14 days before that`] : [d30, `${usd(last30)} in the last 30 days vs ${usd(prior)} a month before that`];
    if (drop >= R.revenueDrop.pct) out.push({ key: 'revenueDrop', rule: 'revenueDrop', level: drop >= Math.max(50, R.revenueDrop.pct * 1.5) ? 'high' : 'medium', title: `Deposits down ${Math.round(drop)}%`, detail });
  }
  const a7 = avgBal(7), a90 = avgBal(90);
  if (R.lowBalance.on && a7 < R.lowBalance.amount) out.push({ key: 'lowBalance', rule: 'lowBalance', level: a7 < 0 ? 'high' : 'medium', title: `Low balance: ${usd(a7)} average over 7 days`, detail: `below your ${usd(R.lowBalance.amount)} line · today ${usd(ser.at(-1).bal)}` });
  if (R.balanceDrop.on && a90 > 0 && a7 >= 0) {
    const drop = (1 - a7 / a90) * 100;
    if (drop >= R.balanceDrop.pct) out.push({ key: 'balanceDrop', rule: 'balanceDrop', level: 'medium', title: `Balance down ${Math.round(drop)}%`, detail: `7-day average ${usd(a7)} vs 90-day average ${usd(a90)}` });
  }
  if (R.negDays.on) {
    const n = ser.slice(-30).filter((s) => s.bal < 0).length;
    if (n >= R.negDays.days) out.push({ key: 'negDays', rule: 'negDays', level: 'high', title: `${n} days below zero in the last 30`, detail: `lowest ${usd(Math.min(...ser.slice(-30).map((s) => s.bal)))}` });
  }
  if (R.returns.on) {
    const rs = tx.filter((t) => t.ret && t.date >= add(today, -29));
    if (rs.length >= R.returns.count) out.push({ key: 'returns', rule: 'returns', level: 'medium', title: `${rs.length} returned items in the last 30 days`, detail: [...new Set(rs.map((t) => t.ret))].join(', ') });
  }
  if (R.share.on && last30 > 0 && b.ourWeek) {
    const sh = (b.ourWeek * 30 / 7) / last30 * 100;
    if (sh >= R.share.pct) out.push({ key: 'share', rule: 'share', level: sh >= R.share.pct * 1.5 ? 'high' : 'medium', title: `Our payment is ${Math.round(sh)}% of deposits`, detail: `${usd(b.ourWeek)} a week against ${usd(last30)} deposited in 30 days` });
  }
  const order = { high: 0, medium: 1 };
  return out.sort((x, y) => order[x.level] - order[y.level]);
}
export { r2 };

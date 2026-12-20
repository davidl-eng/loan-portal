// SAMPLE bank data in the shape Plaid returns (balances + transactions), for the demo deals only, so the
// Bank data section and the Bank monitor can be shown before Plaid is connected. Deterministic per deal.
// Never used for a real deal: isDemoDeal() decides.
const DEMO_IDS = new Set(['LOC-1001', 'LOC-1002', 'MCA-1004', 'MCA-1005', 'MCA-1006']);
export const isDemoDeal = (a) => DEMO_IDS.has(a.dealId) || /^demo\b/i.test(a.name || '');

const r2 = (x) => Math.round(x * 100) / 100;
const add = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dow = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
function rng(seed) { let h = 2166136261; for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// Story per demo deal, so the sample lines up with what the demo shows elsewhere
const STORY = {
  'LOC-1001': { other: { name: 'ACH DEBIT  CAPITAL FUNDING GRP (other lender)', amt: 1150, every: 7, from: -40, fund: 30000 }, dip: { from: -12, f: 0.55 }, path: [[-90, 0.4], [-30, 0.25], [-8, -0.02], [0, -0.01]] }, // bounced R01, past due
  'MCA-1004': { dip: { from: -14, f: 0.5 }, path: [[-90, 0.35], [-20, 0.2], [0, 0.06]] },  // asked to lower the remittance
  'MCA-1005': { other: { name: 'ACH DEBIT  QUICKBIZ ADVANCE (other lender)', amt: 410, every: 1, from: -18, fund: 25000 }, path: [[-90, 0.4], [-18, 0.3], [0, 0.1]] },
};

export function sampleBank(a, c, today, bankLabel = '') {
  const R = rng(a.dealId), S = STORY[a.dealId] || {}, days = 90, start = add(today, -days + 1);
  const last = (a.draws || []).at(-1), per = a.payFreq === 'daily' ? 5 : 1;
  const ourWeek = (last?.payAmt ? last.payAmt * per : c.weeklyNow * per) || 1000; // the regular payment, not a temporary deal change
  const monthly = a.monthlyRevenue || Math.max(40000, ourWeek * 4.33 / 0.12); // our payment ≈ 12% of deposits
  const tx = [];
  // our own debits: the deal's real payments in the window (cleared, pending or bounced)
  for (const p of a.payments) if (p.method !== 'Discount' && p.date >= start && p.date <= today) {
    tx.push({ date: p.date, name: `ACH DEBIT  TRUELINE CAPITAL ${a.dealId}`, amount: -p.amount, cat: 'Our payment', ours: true, pending: p.status === 'pending' });
    if (p.status === 'returned') tx.push({ date: p.retDate || add(p.date, 2), name: `ACH RETURN ${p.retCode || ''} TRUELINE CAPITAL`, amount: p.amount, cat: 'Returned debit', ours: true, ret: p.retCode || 'R01' });
  }
  let open = monthly * (0.3 + R() * 0.15);
  let fundRel = S.other ? S.other.from - 1 : null; while (fundRel != null && [0, 6].includes(dow(add(today, fundRel)))) fundRel--;
  for (let i = 0; i < days; i++) {
    const d = add(start, i), w = dow(d), rel = i - days + 1;
    if (w === 0 || w === 6) continue;
    const dipF = S.dip && rel >= S.dip.from ? S.dip.f : 1;
    tx.push({ date: d, name: 'CARD SETTLEMENT  MERCHANT SERVICES', amount: r2((monthly * 0.7 / 21.7) * (0.6 + R() * 0.8) * dipF), cat: 'Deposit', dep: true });
    if (R() < 0.3) tx.push({ date: d, name: 'MOBILE DEPOSIT / ACH CREDIT CUSTOMER', amount: r2((monthly * 0.3 / 6.5) * (0.5 + R()) * dipF), cat: 'Deposit', dep: true });
    if (w === 5 && Math.floor(i / 7) % 2 === 0) tx.push({ date: d, name: 'PAYROLL  ADP', amount: -r2(monthly * 0.16 * (0.9 + R() * 0.2)), cat: 'Payroll' });
    if (d.endsWith('-01') || (w === 1 && Number(d.slice(8)) <= 3 && !tx.some((t) => t.cat === 'Rent' && t.date.slice(0, 7) === d.slice(0, 7)))) tx.push({ date: d, name: 'RENT  PROPERTY MGMT', amount: -r2(monthly * 0.09), cat: 'Rent' });
    // the other lender's funding lands the business day before its debits start (not revenue)
    if (S.other?.fund && rel === fundRel) tx.push({ date: d, name: S.other.name.replace('ACH DEBIT', 'ACH CREDIT').replace(' (other lender)', ' FUNDING'), amount: S.other.fund, cat: 'Financing deposit', fin: true });
    if (S.other && rel >= S.other.from && (S.other.every === 1 || w === 2)) tx.push({ date: d, name: S.other.name, amount: -S.other.amt, cat: 'Other lender', other: true });
  }
  tx.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (y.amount - x.amount)));
  // day-to-day spending (suppliers, card purchases) follows the deal's balance path, with noise
  const path = S.path || [[-90, 0.4], [0, 0.38]];
  const target = (rel) => { for (let j = 1; j < path.length; j++) if (rel <= path[j][0]) { const [x0, y0] = path[j - 1], [x1, y1] = path[j]; return monthly * (y0 + (y1 - y0) * (rel - x0) / (x1 - x0)); } return monthly * path.at(-1)[1]; };
  const series = []; let bal = open, k = 0;
  for (let i = 0; i < days; i++) {
    const d = add(start, i), rel = i - days + 1, w = dow(d);
    while (k < tx.length && tx[k].date === d) { bal = r2(bal + tx[k].amount); k++; }
    const t = target(rel) * (0.92 + R() * 0.16);
    if (w !== 0 && w !== 6 && bal > t) { const amt = r2((bal - t) * (0.7 + R() * 0.3)); tx.push({ date: d, name: 'SUPPLIER / CARD PURCHASES', amount: -amt, cat: 'Operating' }); bal = r2(bal - amt); }
    series.push({ date: d, bal });
  }
  tx.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : (y.amount - x.amount)));
  { let b2 = open; for (const t of tx) { b2 = r2(b2 + t.amount); t.bal = b2; } }
  const win = (n) => series.slice(-n), avg = (xs) => r2(xs.reduce((t, x) => t + x.bal, 0) / (xs.length || 1));
  const since30 = add(today, -29), dep30 = tx.filter((t) => t.dep && t.date >= since30);
  const deposits30 = r2(dep30.reduce((t, x) => t + x.amount, 0));
  const months = [...new Set(series.map((s) => s.date.slice(0, 7)))].map((m) => {
    const ss = series.filter((s) => s.date.startsWith(m)), tt = tx.filter((t) => t.date.startsWith(m));
    return { month: m, deposits: r2(tt.filter((t) => t.dep).reduce((s, t) => s + t.amount, 0)), count: tt.filter((t) => t.dep).length, avgBal: avg(ss), endBal: ss.at(-1).bal,
      negDays: ss.filter((s) => s.bal < 0).length, nsf: tt.filter((t) => t.ret).length, ours: r2(-tt.filter((t) => t.ours && t.amount < 0).reduce((s, t) => s + t.amount, 0)), partial: ss.length < 28 };
  });
  const others = S.other ? [{ name: S.other.name.replace(/^ACH DEBIT\s+/, '').replace(/ \(other lender\)$/, ''), amount: S.other.amt, freq: S.other.every === 1 ? 'Daily' : 'Weekly', first: add(today, S.other.from) }] : [];
  const flags = [];
  if (S.dip) flags.push(`Deposits down about ${Math.round((1 - S.dip.f) * 100)}% over the last ${-S.dip.from} days`);
  if (others.length) flags.push(`New lender debit found: ${others[0].name}, ${others[0].freq.toLowerCase()} $${others[0].amount.toLocaleString()} since ${new Date(others[0].first + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}`);
  const neg30 = win(30).filter((s) => s.bal < 0).length; if (neg30) flags.push(`${neg30} day${neg30 > 1 ? 's' : ''} with a negative balance in the last 30`);
  const share = deposits30 ? r2((ourWeek * 30 / 7) / deposits30) : 0;
  return { sample: true, bank: bankLabel || 'Checking', refreshed: today, current: series.at(-1).bal, avg30: avg(win(30)), avg90: avg(series), deposits30, depCount30: dep30.length,
    negDays30: neg30, nsf90: tx.filter((t) => t.ret).length, share, ourWeek, others, flags, series, months, recent: tx.slice(-25).reverse(),
    all: tx.slice().reverse().map((t, i) => ({ id: i, date: t.date, name: t.name, amount: t.amount, bal: t.bal, cat: t.cat, ours: !!t.ours, other: !!t.other, ret: t.ret || null, dep: !!t.dep, fin: !!t.fin, pending: !!t.pending })) };
}

// Annual rate <-> factor rate for a level schedule (periodic rate = annual / payments a year: 52 weekly, 260 daily).
// Factor = total repayment / amount = payments x payment per $1.
export function factorFromRate(rate, n0, per = 52) {
  const n = Number(n0), w = Number(rate) / per;
  if (!(n > 0) || !(rate >= 0)) return NaN;
  return w === 0 ? 1 : (n * w) / (1 - Math.pow(1 + w, -n));
}
export function rateFromFactor(factor, n0, per = 52) {
  const f = Number(factor), n = Number(n0);
  if (!(n > 0) || !(f >= 1)) return NaN;
  let lo = 0, hi = 200;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (factorFromRate(mid, n, per) < f) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

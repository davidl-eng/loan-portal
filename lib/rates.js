// Annual rate <-> factor rate for a level weekly schedule (weekly rate = annual / 52).
// Factor = total repayment / amount = weeks x weekly payment per $1.
export function factorFromRate(rate, weeks) {
  const n = Number(weeks), w = Number(rate) / 52;
  if (!(n > 0) || !(rate >= 0)) return NaN;
  return w === 0 ? 1 : (n * w) / (1 - Math.pow(1 + w, -n));
}
export function rateFromFactor(factor, weeks) {
  const f = Number(factor), n = Number(weeks);
  if (!(n > 0) || !(f >= 1)) return NaN;
  let lo = 0, hi = 50;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (factorFromRate(mid, n) < f) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

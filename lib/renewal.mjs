// Renewal offer math, shared by the deal page, the emails and the client's portal.
const r2 = (x) => Math.round(x * 100) / 100;
// MCA: amount x factor = payback, spread over `payments`; a line of credit: simple rate on the amount over the term.
export function renewalTerms({ amount, factor, rate, payments, payAmount, feePct = 0, payoff = 0, mca = true }) {
  amount = Number(amount) || 0; payments = Math.round(Number(payments) || 0);
  if (!(amount > 0)) return null;
  const f = mca ? Number(factor) || 0 : 1 + (Number(rate) || 0);
  const payback = r2(amount * (f || 1));
  const pay = Number(payAmount) > 0 ? r2(Number(payAmount)) : payments > 0 ? r2(payback / payments) : 0;
  const n = payments > 0 ? payments : pay > 0 ? Math.ceil(payback / pay - 1e-9) : 0;
  const fee = r2(amount * (Number(feePct) || 0)), po = r2(Math.min(Number(payoff) || 0, amount));
  return { amount, factor: f, payback, payments: n, pay, fee, payoff: po, net: r2(amount - fee - po) };
}

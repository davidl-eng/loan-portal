// The draw confirmation a customer accepts with each draw request (Exhibit A of the deal's master agreement).
// MCA-worded deals: Trueline's Form of Draw Confirmation (sale of additional future receipts), word for word.
// Loan-worded deals: the Master Business Line of Credit Agreement's Form of Advance Request and Loan Confirmation.
// Pure: the customer's form shows it live, and the server rebuilds it on submit so the saved copy is ours, not the browser's.
import { r2, pmtOf, nextBiz, d2n, n2d, freqWord, firstPayDate } from './engine.mjs';

const PER = { weekly: 52, daily: 260 };
const usd = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mdy = (s) => (s ? `${s.slice(5, 7)}/${s.slice(8, 10)}/${s.slice(0, 4)}` : '');
const longDate = (s) => (s ? new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '__________');
const factorOf = (rate, n, per) => { const w = rate / per; return w === 0 ? 1 : (n * w) / (1 - Math.pow(1 + w, -n)); };

// Pricing for a new draw from the deal's default terms (the same terms a staff-entered draw starts from).
export function drawTerms(a, amount, today, over = {}) {
  const freq = a.payFreq === 'daily' ? 'daily' : 'weekly', per = PER[freq];
  const n = Number(over.n) || Number(a.defTerm) || 0, last = [...a.draws].reverse().find((d) => d.factor > 0);
  let factor, pay;
  if (over.factor >= 1 && n > 0) { factor = Number(over.factor); pay = r2(amount * factor / n); }
  else if (a.defRate > 0 && n > 0) { pay = pmtOf(amount, a.defRate, n, per); factor = factorOf(a.defRate, n, per); }
  else if (last && n > 0) { factor = last.factor; pay = r2(amount * factor / n); }
  else { factor = 1; pay = n > 0 ? r2(amount / n) : 0; }
  const fee = r2(amount * (over.feePct != null && over.feePct !== '' ? Number(over.feePct) : (a.drawFeePct || 0)));
  const orig = a.draws.length === 0 ? r2((a.limit || 0) * (a.origPct || 0)) : 0;
  const funding = n2d(nextBiz(d2n(today)));
  const first = firstPayDate(funding, a.payDay ?? 1, freq);
  const maturity = n > 0 ? (freq === 'daily' ? (() => { let d = d2n(first); for (let i = 1; i < n; i++) d = nextBiz(d); return n2d(d); })() : n2d(d2n(first) + 7 * (n - 1))) : null;
  const repay = r2(pay * n);
  return { freq, n, factor: Math.round(factor * 100) / 100, pay, fee, orig, net: r2(amount - fee - orig), repay, charge: r2(repay - amount), funding, first, maturity };
}

export function drawConfirmation(a, c, { amount, today, name = '', title = '', over = {} }) {
  const t = drawTerms(a, amount, today, over), num = String(a.draws.length + 1).padStart(4, '0');
  const merchant = (a.legalName || a.name || '').toUpperCase(), freqLabel = freqWord(a)[0].toUpperCase() + freqWord(a).slice(1);
  const total = r2((c.weeklyNow || 0) + t.pay);
  const monthly = a.monthlyRevenue > 0 ? a.monthlyRevenue : null;
  const pct = monthly ? (t.pay * PER[t.freq] / 12) / monthly * 100 : null;
  if (a.mode === 'mca') return {
    kind: 'mca', number: num, amount, terms: t, total,
    heading: ['TRUELINE CAPITAL', 'EXHIBIT A', 'FORM OF DRAW CONFIRMATION', '(Sale of Additional Future Receipts)'],
    intro: `This Draw Confirmation (this “Confirmation”) is delivered under the Master Trueline Capital Purchase Agreement dated ${longDate(a.agreementDate)} (the “Agreement”) between Trueline Capital, LLC (“Trueline Capital”) and ${merchant} (“Merchant”). Capitalized terms not defined here have the meanings given in the Agreement. Each draw is a separate Sale of a Purchased Percentage of Merchant’s future Receipts and is not a loan.`,
    parts: [
      { h: 'PART I — DRAW REQUEST', rows: [['Confirmation / Draw Number', num], ['Request Date', mdy(today)], ['Requested By (Authorized Representative)', name.toUpperCase()],
        ['Funding Date', mdy(t.funding)], ['Payment Frequency', freqLabel]] },
      { h: 'PART II — THIS DRAW (NEW SALE)', rows: [['New Draw — Transaction Amount', usd(amount)], ['Less: Fees per Appendix A (if any)', usd(t.fee + t.orig)],
        ['Less: Prior Sale Balance Settled from This Draw (if any)', usd(0)], ['Net Amount Funded to Merchant’s Account', usd(t.net)], ['Factor Rate', 'x' + t.factor.toFixed(2)],
        ['Purchased Amount for This Draw (Payback)', usd(t.repay)], ['Purchased Percentage for This Draw', pct == null ? '__________' : pct.toFixed(2) + ' %'],
        ['New Pro-Rata Debit for This Draw', `${usd(t.pay)} per Payment Frequency`], ['New Total Remittance (One Unified Debit — All Open Draws)', `${usd(total)} per Payment Frequency`]] }],
    ackTitle: 'ACKNOWLEDGMENTS',
    ack: [
      ['Sale, Not a Loan.', 'This draw is a purchase of future Receipts at a discount. There is no interest rate, fixed payment schedule, or fixed term, and the Purchased Amount for this draw is collected only as Receipts are generated.'],
      ['Remittance Is an Estimate.', 'Each Remittance shown above is a good-faith estimate of the applicable Purchased Percentage of Merchant’s Receipts and remains subject to reconciliation and adjustment under Section 1.3 of the Agreement, separately for each open Sale.'],
      ['Combined Debit.', 'Merchant authorizes Trueline Capital to debit the New Total Remittance shown above from the Account under the Authorization Agreement. Each Sale’s Remittance stops once its Purchased Amount has been delivered in full.'],
      ['Within Master Limits.', 'The amounts in this Confirmation do not exceed the Maximum Transaction Amount, Maximum Purchased Amount, Maximum Purchased Percentage or Maximum Remittance Amount in the Master Transaction Disclosure.'],
      ['Merchant Certifications.', 'As of the date of this draw, Merchant restates the representations, warranties and covenants in Section 2 of the Agreement (including Section 2.11, No Bankruptcy), confirms that no Breach of Contract exists, and confirms the funds are for business purposes only.'],
      ['Draw Request Is Merchant’s Agreement.', 'Merchant’s request for a draw, whether made by e-mail, text message, the customer portal or other electronic means from Merchant or its Authorized Representative, is Merchant’s agreement to the terms of this Confirmation and to the Sale described in it, and has the same effect as Merchant’s signature. No signature by Merchant or any Guarantor is required for this Confirmation to be binding.'],
      ['Delivery and Acceptance.', 'Trueline Capital may deliver this Confirmation by e-mail, text message or the customer portal. Settlement of the Transaction Amount into Merchant’s Account constitutes Trueline Capital’s acceptance; no Trueline Capital signature is required. If Merchant does not object in writing within one (1) Business Day after the Funding Date, the terms of this Confirmation are conclusively accepted.']],
    accept: [['Requested By (Authorized Representative)', name], ['Title', title], ['Date', mdy(today)]],
  };
  return {
    kind: 'loan', number: num, amount, terms: t, total,
    heading: ['TRUELINE CAPITAL', 'EXHIBIT A', 'FORM OF ADVANCE REQUEST AND LOAN CONFIRMATION'],
    intro: `This Advance Request and Loan Confirmation is entered under the Master Business Line of Credit and Security Agreement dated ${longDate(a.agreementDate)} between TRUELINE CAPITAL LLC and ${merchant} (the “Agreement”). Capitalized terms not defined here have the meanings in the Agreement.`,
    parts: [
      { h: 'Part I - Advance Request (Request for Funds)', rows: [['Request Date', mdy(today)], ['Requested Funding Date', mdy(t.funding)], ['Requested Loan Amount', usd(amount)], ['Authorized Advance Requester', name]],
        after: 'Borrower requests the Loan described above and certifies that: the request is solely for business purposes; all information provided to Lender is accurate; each representation and warranty in the Loan Documents is true as of this request; no Default or Event of Default exists; all material debt and accounts have been disclosed; and Borrower authorizes Lender to complete current underwriting and obtain bank, processor, credit, and other information permitted by the Loan Documents.' },
      { h: 'Part II - Loan Confirmation (Individual Loan Terms)', rows: [['Loan Number', num], ['Funding Date', mdy(t.funding)], ['Gross Loan Amount', usd(amount)], ['Origination / Funding Fee', usd(t.fee + t.orig)],
        ['Other Disclosed Fees', usd(0)], ['Existing Loan / Other Payoff Amount', usd(0)], ['Net Proceeds to Borrower', usd(t.net)], ['Contracted Finance Charge (Interest Amount)', usd(t.charge)],
        ['Contracted Repayment Amount', usd(t.repay)], ['Number of Payments', String(t.n)], ['Payment Amount', usd(t.pay)], ['Payment Frequency', freqLabel], ['First Payment Date', mdy(t.first)],
        ['Maturity Date', mdy(t.maturity)], ['Default Rate (if applicable)', 'As stated in the Agreement'], ['Late / Returned - Payment Fees', a.nsfFee > 0 ? `${usd(a.nsfFee)} per returned payment` : 'As stated in the Agreement'],
        ['Prepayment Terms', 'As stated in the Agreement'], ['Applicable State Rider / Disclosure', 'As stated in the Agreement'], ['New total payment (all open loans)', `${usd(total)} ${freqWord(a)}`]] }],
    ackTitle: null,
    ack: [[null, 'By accepting this Loan Confirmation, Borrower agrees that the Loan is an absolute loan obligation governed by the Agreement; accepts the Contracted Finance Charge, Contracted Repayment Amount, payment schedule, maturity, prepayment terms, and applicable State Rider; authorizes deduction of disclosed fees and application of any stated payoff amounts; repeats the certifications in Part I as of funding; and acknowledges that approval or funding of this Loan does not obligate Lender to make another Loan. Delivery of this Loan Confirmation is not a commitment to fund; the Loan becomes effective only upon Lender’s acceptance in Utah and funding as provided in Section 13.8.']],
    acceptTitle: 'BORROWER ACCEPTANCE',
    accept: [['By', name], ['Name', name], ['Title', title], ['Date', mdy(today)]],
    footer: 'Lender acceptance occurs in Utah as provided in Section 13.8; no Lender signature is required.',
  };
}

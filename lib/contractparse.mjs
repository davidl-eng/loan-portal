// Reads a signed Trueline agreement (loan Facility Schedule + Loan Confirmation, or MCA Purchase Agreement) into deal terms.
// Input: the text lines of the PDF (lib/pdftext.js). Works on "Label value" table rows and "Label: value" form fields.
import { moneyOf } from './appparse.mjs';
import { rateFromFactor } from './rates.js';
import { abaOk } from './ach.mjs';

const T = [ // [key, label at the start of a line, kind]
  ['legal_name', /borrower\s*(entity\s*)?legal\s*name(\s*\(s\))?|merchant\s*legal\s*name/i, 'text'],
  ['dba', /d\s*\/?\s*b\s*\/?\s*a(\s*\/\s*additional\s*merchant\s*name)?(\s*\(if\s*any\))?/i, 'text'],
  ['ein', /ein(\s*\(s\))?|merchant\s*tax\s*id(\s*(number|no\.?|#))?|federal\s*tax\s*id/i, 'ein'],
  ['state_formed', /jurisdiction\s*of\s*formation|state\s*of\s*organization/i, 'text'],
  ['limit', /facility\s*amount|maximum\s*transaction\s*amount/i, 'money'],
  ['max_purchased', /maximum\s*purchased\s*amount/i, 'money'],
  ['purchased_pct', /maximum\s*purchased\s*percentage/i, 'pct'],
  ['max_remit', /maximum\s*remittance\s*amount/i, 'money'],
  ['min_loan', /minimum\s*loan\s*amount/i, 'money'],
  ['pay_freq', /payment\s*frequency/i, 'freq'],
  ['facility_fee', /facility\s*fee/i, 'fee'],
  ['orig_fee', /origination\s*\/?\s*(funding\s*)?fee/i, 'fee'],
  ['draw_fee', /draw\s*fee/i, 'fee'],
  ['nsf', /nsf\s*fee|late\s*\/\s*returned[-\s]*payment\s*fees?|returned[-\s]*payment\s*fee/i, 'money'],
  ['gross', /gross\s*loan\s*amount/i, 'money'],
  ['funding_date', /funding\s*date/i, 'date'],
  ['finance_charge', /contracted\s*finance\s*charge(\s*\(interest\s*amount\))?/i, 'money'],
  ['repay', /contracted\s*repayment\s*amount/i, 'money'],
  ['n_pay', /number\s*of\s*payments/i, 'int'],
  ['pay_amt', /payment\s*amount/i, 'money'],
  ['first_pay', /first\s*payment\s*date/i, 'date'],
  ['maturity', /maturity\s*date/i, 'date'],
  ['agreement_date', /agreement\s*date/i, 'date'],
  ['phone', /business\s*phone/i, 'phone'],
  ['contact', /contact\s*name/i, 'text'],
  ['cell', /contact\s*phone/i, 'phone'],
  ['email', /e-?mail(\s*address)?/i, 'email'],
  ['epd', /early\s*payoff\s*discount|prepayment\s*terms/i, 'text'],
  ['bank_name', /financial\s*institution|bank\s*name/i, 'text'],
  ['holder', /account\s*(holder\s*)?name/i, 'text'],
  ['routing', /(aba\s*)?routing\s*(number|no\.?|#)?/i, 'routing'],
  ['account_no', /account\s*(number|no\.?|#)/i, 'acct'],
  ['acct_type', /account\s*type/i, 'acctType'],
];
const BANK = ['bank_name', 'holder', 'routing', 'account_no', 'acct_type'];

const money0 = (v) => { const m = String(v).replace(/,/g, '').match(/^\$?\s*(\d+(?:\.\d{1,2})?)\b/); return m ? +m[1] : moneyOf(v); };
const pctOf = (v) => { const m = String(v).match(/(\d{1,3}(?:\.\d+)?)\s*%/); return m && +m[1] <= 100 ? +m[1] / 100 : null; };
const dateOf = (v) => {
  const s = String(v).trim(); let m = s.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; }
  m = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
  const d = new Date(s.replace(/(\d)(st|nd|rd|th)\b/, '$1')); return /[a-z]{3}/i.test(s) && !isNaN(d) ? d.toISOString().slice(0, 10) : null;
};
function fit(kind, v) {
  const s = String(v).replace(/\s+/g, ' ').trim();
  switch (kind) {
    case 'text': return /[a-z0-9]/i.test(s) && s.length <= 120 ? s : null;
    case 'money': return /\d/.test(s) ? moneyOf(s) : null;
    case 'pct': return pctOf(s.includes('%') ? s : s + '%');
    case 'int': { const m = s.match(/^\d{1,4}\b/); return m ? +m[0] : null; }
    case 'date': return dateOf(s);
    case 'ein': { const d = s.replace(/\D/g, ''); return d.length === 9 ? `${d.slice(0, 2)}-${d.slice(2)}` : null; }
    case 'phone': { const d = s.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null; }
    case 'email': { const m = s.match(/[\w.+-]+@[\w-]+\.[\w.-]+/); return m ? m[0].toLowerCase() : null; }
    case 'freq': return /daily|business\s*day/i.test(s) ? 'daily' : /bi-?\s*weekly|every\s*other/i.test(s) ? 'biweekly' : /weekly/i.test(s) ? 'weekly' : /monthly/i.test(s) ? 'monthly' : null;
    case 'fee': { const p = pctOf(s); if (p != null) return { pct: p }; const m = /\d/.test(s) ? money0(s) : null; return m != null ? { amt: m } : null; }
    case 'routing': { const d = s.replace(/\D/g, ''); return d.length === 9 && abaOk(d) ? d : null; }
    case 'acct': { const d = s.replace(/[^0-9A-Za-z-]/g, ''); return /^[0-9A-Za-z-]{4,17}$/.test(d) && /\d{4}/.test(d) ? d : null; }
    case 'acctType': return /sav/i.test(s) ? 'savings' : /check/i.test(s) ? 'checking' : null;
  }
  return null;
}

export const isContract = (text) => /master\s*business\s*line\s*of\s*credit|purchase\s*agreement|loan\s*confirmation|facility\s*schedule|maximum\s*transaction\s*amount/i.test(text);
export const contractKind = (text) => /purchase\s*agreement|purchased\s*amount|maximum\s*transaction\s*amount/i.test(text) ? 'mca'
  : /line\s*of\s*credit|loan\s*confirmation|facility\s*schedule/i.test(text) ? 'loan' : null;

// Raw label -> value pairs. First filled value wins (the schedules come before the boilerplate).
export function readContract(lines) {
  const f = {};
  for (const raw of lines) {
    const line = String(raw).replace(/\s+/g, ' ').trim();
    if (!line || line.length > 180 || /^[“"'‘(]/.test(line)) continue;
    for (const [key, re, kind] of T) {
      if (f[key] != null) continue;
      const m = line.match(new RegExp('^(?:\\d{1,2}\\.\\s*)?(?:' + re.source + ')\\s*', 'i'));
      if (!m) continue;
      const rest = line.slice(m[0].length).replace(/^[\s:–—-]*/, '').replace(/^\$\s*/, '').replace(/_{2,}/g, ' ').trim();
      if (!rest || /^(means|shall|is|has|will|the|of|in|and)\b/i.test(rest)) break;
      const v = fit(kind, rest);
      if (v != null) f[key] = v;
      break;
    }
  }
  return f;
}

// Deal terms for the account form, plus a first draw (loan confirmations) and the bank account (ACH page), if present.
export function contractTerms(lines) {
  const text = lines.join('\n'), kind = contractKind(text), f = readContract(lines), notes = [];
  const freq = f.pay_freq === 'daily' ? 'daily' : f.pay_freq === 'weekly' ? 'weekly' : null;
  if (f.pay_freq && !freq) notes.push(`Payment frequency in the contract is ${f.pay_freq}; the portal supports weekly or daily, so it was left as is.`);
  const per = freq === 'daily' ? 260 : 52;
  const t = { mode: kind, limit: f.limit, payFreq: freq, legalName: f.legal_name, dba: f.dba, ein: f.ein, phone: f.phone, cell: f.cell, email: f.email, contact: f.contact, nsfFee: f.nsf };
  // repayment per $1 and the number of payments
  let base = kind === 'mca' ? f.limit : f.gross, total = kind === 'mca' ? f.max_purchased : (f.repay ?? (f.gross && f.finance_charge != null ? f.gross + f.finance_charge : null));
  let n = f.n_pay ?? null, pay = kind === 'mca' ? f.max_remit : f.pay_amt;
  if (!n && total && pay) n = Math.round(total / pay);
  const factor = base && total && total >= base ? total / base : null;
  if (factor) t.factor = +factor.toFixed(4);
  if (n) t.defTerm = n;
  if (kind === 'mca' && pay) t.payAmt = pay;               // the remittance, for a one-time advance
  if (f.funding_date) t.funded = f.funding_date;
  if (factor && n) { const r = rateFromFactor(factor, n, per); if (Number.isFinite(r)) t.defRate = +r.toFixed(6); }
  if (factor && !n) notes.push('The contract gives a repayment amount but no number of payments, so the rate could not be worked out. Enter the term and the factor rate.');
  const feeOf = (x, b) => x?.pct ?? (x?.amt != null && b ? x.amt / b : null);
  const drawFee = feeOf(f.orig_fee, f.gross) ?? feeOf(f.draw_fee, f.gross);
  if (drawFee != null) t.drawFeePct = +drawFee.toFixed(6);
  const orig = feeOf(f.facility_fee, f.limit); if (orig != null) t.origPct = +orig.toFixed(6);
  const epd = f.epd ? pctOf(f.epd) : null; if (epd != null) t.epd = epd;
  const draw = kind === 'loan' && f.gross && f.funding_date ? { amount: f.gross, date: f.funding_date, rate: t.defRate, term: n, feePct: drawFee ?? undefined, payAmt: f.pay_amt, firstPay: f.first_pay } : null;
  const bank = f.routing && f.account_no ? { holder: f.holder || f.legal_name || null, bank: f.bank_name || null, routing: f.routing, account: f.account_no, type: f.acct_type || 'checking' } : null;
  for (const k of Object.keys(t)) if (t[k] == null) delete t[k];
  return { kind, terms: t, draw, bank, raw: Object.fromEntries(Object.entries(f).filter(([k]) => !BANK.includes(k))), notes };
}

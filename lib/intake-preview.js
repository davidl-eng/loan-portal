import 'server-only';
import { makeContract } from '@/lib/contract-make';
import { toEngine } from '@/lib/data';
import { KINDS } from '@/lib/contracts.mjs';

// New account, "Generate a new contract": builds the contract from what's typed on the form, before the deal exists.
// Nothing is saved: no deal, no draft, no file. The PDF comes back for the page to show; notes ride in a header.
const n = (v) => { const x = Number(String(v ?? '').replace(/[$,%\s]/g, '')); return Number.isFinite(x) ? x : NaN; };
const pct = (v) => (Number.isFinite(n(v)) ? n(v) / 100 : 0);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const bad = (m) => ({ err: m });

export async function previewContract(sb, profile, fd) {
  const g = (k, max = 200) => String(fd.get(k) || '').trim().slice(0, max);
  const kind = g('c_kind', 40), adv = fd.get('docs') === 'advance';
  if (!KINDS[kind]) return bad('Pick the agreement first.');
  if (!g('name')) return bad('Fill in the business name first.');

  const owners = [1, 2].map((i) => ({ name: g(`o${i}_name`), title: g(`o${i}_title`), email: g(`o${i}_email`), cell: g(`o${i}_cell`), address: g(`o${i}_address`) })).filter((o) => o.name);
  let ents = []; try { ents = JSON.parse(String(fd.get('cross_entities') || '[]')); } catch { /* none */ }
  const acc = {
    id: 'preview', deal_id: 'NEW', name: g('name'), legal_name: g('legal_name') || null, dba: g('dba') || null, ein: g('ein') || null, entity_type: g('entity_type') || null,
    address: g('address') || null, city: g('city') || null, state: g('state') || null, zip: g('zip') || null, phone: g('phone') || null, cell: g('cell') || null, email: g('email') || null,
    contact: g('contact') || null, monthly_revenue: Number.isFinite(n(fd.get('monthly_revenue'))) && fd.get('monthly_revenue') ? n(fd.get('monthly_revenue')) : null,
    owners, cross_entities: ents, org_state: g('org_state') || null, brand: g('brand') || 'trueline',
    mode: adv ? 'mca' : fd.get('mode') === 'mca' ? 'mca' : 'loan', product: adv ? 'mca' : 'loc',
    pay_day: Number(fd.get('pay_day') ?? 1), pay_freq: fd.get('pay_freq') === 'daily' ? 'daily' : 'weekly', nsf_fee: n(fd.get('nsf') || 35),
  };
  let draw = null;
  if (adv) {
    const amount = n(fd.get('amount')), factor = n(fd.get('factor')), pay = n(fd.get('pay_amount')), date = g('funded', 10);
    if (!(amount > 0) || !(factor >= 1) || !(pay > 0) || !isDate(date)) return bad('Fill in the purchase price, factor, remittance and funded date first.');
    const count = Math.ceil(Math.round(amount * factor * 100) / 100 / pay - 1e-9);
    Object.assign(acc, { credit_limit: amount, def_rate: 0, def_term: count, draw_fee_pct: pct(fd.get('fee') || 0), orig_pct: 0 });
    draw = { id: 'preview-draw', draw_date: date, amount, rate: 0, term: count, fee_pct: pct(fd.get('fee') || 0), factor, pay_amount: pay };
  } else {
    Object.assign(acc, { credit_limit: n(fd.get('limit')), def_rate: pct(fd.get('rate')), def_term: Number(fd.get('term')), draw_fee_pct: pct(fd.get('fee')), orig_pct: pct(fd.get('orig') || 0) });
    if (!(acc.credit_limit > 0)) return bad('Fill in the credit line first.');
    const amount = n(fd.get('draw_amount')), date = g('draw_date', 10);
    if (fd.get('first_draw') && amount > 0 && isDate(date)) draw = { id: 'preview-draw', draw_date: date, amount, rate: acc.def_rate, term: acc.def_term, fee_pct: acc.draw_fee_pct };
  }
  const a = toEngine(acc, draw ? [draw] : []);
  const brandKind = ['orange', 'epic', 'montium', 'fantastic'].includes(kind);
  if ((brandKind || kind === 'loan_confirmation') && !draw) return bad('This agreement is filled from the advance: fill in its amount and date first.');

  const signers = [1, 2].map((i) => ({ name: g(`c_s${i}_name`, 120) || (i === 1 ? g('o1_name', 120) || g('contact', 120) : g('o2_name', 120)), title: g(`c_s${i}_title`, 80) || g(`o${i}_title`, 80) || 'Owner',
    email: (g(`c_s${i}_email`) || g(`o${i}_email`) || (i === 1 ? g('email') : '')).toLowerCase() }));
  const ssns = {}; for (const i of [1, 2]) { const d = g(`o${i}_ssn`, 20).replace(/\D/g, ''); if (d.length === 9) ssns[i] = `${d.slice(0, 3)}-${d.slice(3, 5)}-${d.slice(5)}`; }
  const routing = g('bank_routing', 20).replace(/\D/g, ''), acct = g('bank_account', 20);
  const bank = fd.get('save_bank') && !fd.get('bank_skip') && routing && acct ? { bank: g('bank_name'), holder: g('bank_holder'), routing, account: acct, type: fd.get('bank_type') === 'savings' ? 'savings' : 'checking' } : null;

  const r = await makeContract(sb, profile, 'preview', { kind, date: g('c_date', 10), drawId: draw ? 'preview-draw' : null, signers, orgState: g('org_state', 40) },
    { account: a, ssns, bank, banks: bank ? [{ bank: bank.bank, routing: bank.routing, account: bank.account }] : [] });
  return r;
}

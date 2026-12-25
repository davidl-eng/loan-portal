// Loads accounts from the database and reshapes them into what the payment engine expects.
import { effectiveChanges } from './changes.mjs';
import { compute } from '@/lib/engine.mjs';
import { todayNY } from '@/lib/fmt';

const num = (x) => (x == null ? 0 : Number(x));

export function toEngine(acc, draws = [], payments = [], fees = [], brokers = []) {
  return {
    id: acc.id, dealId: acc.deal_id, name: acc.name, contact: acc.contact, email: acc.email, mode: acc.mode, product: acc.product || 'loc', status: acc.status,
    limit: num(acc.credit_limit), payDay: acc.pay_day, payFreq: acc.pay_freq || 'weekly', defRate: num(acc.def_rate), defTerm: acc.def_term,
    drawFeePct: num(acc.draw_fee_pct), origPct: num(acc.orig_pct), nsfFee: num(acc.nsf_fee), epd: num(acc.early_payoff_disc),
    pdTarget: acc.paydown_target, pdEffect: acc.paydown_effect, expires: acc.expires, evergreen: acc.evergreen,
    legalName: acc.legal_name, dba: acc.dba, ein: acc.ein, entityType: acc.entity_type, industry: acc.industry, startDate: acc.start_date, agreementDate: acc.agreement_date, address: acc.address, city: acc.city, state: acc.state, zip: acc.zip,
    website: acc.website, monthlyRevenue: acc.monthly_revenue == null ? null : num(acc.monthly_revenue), requested: acc.requested == null ? null : num(acc.requested), owners: acc.owners || [],
    phone: acc.phone, cell: acc.cell, underwriterEmail: acc.underwriter_email, crossEntities: acc.cross_entities || [], orgState: acc.org_state, contractSource: acc.contract_source || 'portal', brand: acc.brand || 'trueline', funder: acc.funder,
    brokers: (brokers || []).map((b) => ({ id: b.id, brokerId: b.broker_id, drawId: b.draw_id || null, up: b.upfront_pct == null ? null : num(b.upfront_pct), tr: b.trailing_pct == null ? null : num(b.trailing_pct), onLimit: !!b.on_limit })),
    draws: draws.map((d) => ({ id: d.id, date: d.draw_date, amount: num(d.amount), rate: num(d.rate), term: d.term, feePct: num(d.fee_pct), factor: d.factor == null ? 0 : num(d.factor), payAmt: d.pay_amount == null ? 0 : num(d.pay_amount), note: d.note, disbursed: d.disbursed, disbursedRef: d.disbursed_ref, batchId: d.batch_id, fundSpeed: d.fund_speed || null, fundAt: d.fund_requested_at || null, fundBy: d.fund_requested_by || null, fundNote: d.fund_note || null }))
      .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)),
    payments: payments.map((p) => ({ id: p.id, date: p.pay_date, amount: num(p.amount), status: p.status, method: p.method, kind: p.kind,
      target: p.target || undefined, effect: p.effect || undefined, ref: p.ref, trace: p.trace, retCode: p.ret_code, bankId: p.bank_account_id || undefined, batchId: p.batch_id || undefined, retDate: p.ret_date, clearDate: p.clear_date, reversedOn: p.reversed_on, reversedReason: p.reversed_reason, corrects: p.corrects, postedOn: p.posted_on, note: p.note, bankRef: p.bank_ref, batchId: p.batch_id })),
    fees: fees.map((f) => ({ id: f.id, date: f.fee_date, amount: num(f.amount), desc: f.description })),
    requests: [],
  };
}

const group = (rows) => rows.reduce((m, r) => ((m[r.account_id] ||= []).push(r), m), {});

// Brands the signed-in staff member may work with: a login limited to some brands (People page) only gets those,
// so brand pickers, letterheads and agreement lists never offer another brand.
export async function loadBrands(sb) {
  const [{ data }, { data: { user } = {} }] = await Promise.all([sb.from('brands').select('*').order('sort'), sb.auth.getUser()]);
  let only = null;
  if (user) { const { data: p } = await sb.from('profiles').select('scope_brands').eq('id', user.id).maybeSingle(); only = p?.scope_brands?.length ? p.scope_brands : null; }
  return (data || []).filter((b) => !only || only.includes(b.code));
}

// Active debit instructions per account, for the schedule: cancelled ones and the cancellations themselves drop out.
async function changesFor(sb, ids) {
  if (!ids.length) return {};
  const { data, error } = await sb.rpc('schedule_changes', { accs: ids });
  if (error) return {};
  const by = {};
  for (const x of data || []) (by[x.account_id] ||= []).push({ id: x.id, kind: x.kind, start: x.start_date, end: x.end_date, amount: x.amount == null ? null : Number(x.amount), bankId: x.bank_account_id || null, cancels: x.cancels });
  return Object.fromEntries(Object.entries(by).map(([k, v]) => [k, effectiveChanges(v)]));
}

// product: 'loc' or 'mca' loads only that product's deals; leave it out for every deal (bank files, jobs).
export async function loadAll(sb, product) {
  let aq = sb.from('accounts').select('*').order('deal_id');
  if (product) aq = aq.eq('product', product);
  const [a, d, p, f, b] = await Promise.all([
    aq,
    sb.from('draws').select('*'),
    sb.from('payments').select('*'),
    sb.from('fees').select('*'),
    sb.from('deal_brokers').select('*'),
  ]);
  const err = a.error || d.error || p.error || f.error;
  if (err) throw new Error(err.message);
  const D = group(d.data), P = group(p.data), F = group(f.data), B = group(b.data || []), asOf = todayNY();
  const CH = await changesFor(sb, a.data.map((x) => x.id));
  return a.data.map((acc) => { const e = toEngine(acc, D[acc.id], P[acc.id], F[acc.id], B[acc.id]); e.changes = CH[acc.id] || []; return { a: e, c: compute(e, asOf) }; });
}

export async function loadOne(sb, id) {
  const [a, d, p, f, r, o, b, ro] = await Promise.all([
    sb.from('accounts').select('*').eq('id', id).maybeSingle(),
    sb.from('draws').select('*').eq('account_id', id),
    sb.from('payments').select('*').eq('account_id', id).order('pay_date', { ascending: false }),
    sb.from('fees').select('*').eq('account_id', id),
    sb.from('requests').select('*').eq('account_id', id).order('created_at', { ascending: false }),
    sb.from('offers').select('*').eq('account_id', id).order('created_at', { ascending: false }),
    sb.from('deal_brokers').select('*').eq('account_id', id),
    sb.from('renewal_offers').select('*').eq('account_id', id).order('created_at', { ascending: false }),
  ]);
  if (a.error) throw new Error(a.error.message);
  if (!a.data) return null;
  const e = toEngine(a.data, d.data, p.data, f.data, b.data);
  e.changes = (await changesFor(sb, [id]))[id] || [];
  return { a: e, c: compute(e, todayNY()), requests: r.data || [], offers: o.data || [], renewals: ro.data || [] };
}

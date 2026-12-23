import { syndicationRows, collectedByDraw } from '@/lib/syndication.mjs';
import { planInputs } from '@/lib/returns.mjs';
import ReturnPlanner from './returns-client';
import { saveReturnTargets } from '../../actions';

// Lender-only: discount, bulk paydown and return planner for this deal. Loads who shares in it, then hands plain numbers to the browser.
export default async function Returns({ sb, r, today, canSave }) {
  const { a, c } = r;
  const [{ data: synds }, { data: brokers }, { data: parts }, { data: tg }] = await Promise.all([sb.from('syndicators').select('*'), sb.from('brokers').select('*'),
    sb.from('participations').select('*').eq('account_id', a.id), sb.from('return_targets').select('*').eq('id', 1).maybeSingle()]);
  const { rows, draws } = syndicationRows([r], parts || [], synds || [], brokers || []);
  const S = Object.fromEntries((synds || []).map((s) => [s.id, s])), B = Object.fromEntries((brokers || []).map((b) => [b.id, b]));
  // All the deal's brokers together, as one starting rate for the planner: upfront weighted by draw size, trailing likewise.
  const drawn = draws.reduce((t, x) => t + x.d.amount, 0), withB = draws.filter((x) => x.brokers?.length);
  const up = drawn > 0 ? draws.reduce((t, x) => t + x.comm, 0) / drawn : 0;
  const tr = drawn > 0 ? draws.reduce((t, x) => t + x.d.amount * (x.brokers || []).reduce((s, b) => s + b.tr, 0), 0) / drawn : 0;
  const names = [...new Set(withB.flatMap((x) => x.brokers.map((b) => B[b.brokerId]?.name).filter(Boolean)))];
  const broker = names.length ? { name: names.join(' + '), up, tr } : null;
  const shares = {}, comm = {}, synFee = {}, trShare = {};
  for (const { d, comm: cm } of draws) { shares[d.id] = 0; comm[d.id] = cm; synFee[d.id] = 0; trShare[d.id] = 1; }
  for (const x of rows) {
    shares[x.drawId] += x.share; comm[x.drawId] -= x.commShare; synFee[x.drawId] += x.share * Number(S[x.syndicatorId]?.fee_pct || 0);
    if (S[x.syndicatorId]?.shares_comm !== false) trShare[x.drawId] -= x.share;
  }
  const col = collectedByDraw(a, c), collected = Object.fromEntries(Object.entries(col).map(([k, v]) => [k, v.tot]));
  const list = planInputs(a, c, { shares, comm, up, tr, synFee, trShare, collected }, today);
  const targets = { minMultiple: Number(tg?.min_multiple ?? 1.2), minAnnual: Number(tg?.min_annual ?? 0.4) };
  return <ReturnPlanner draws={list} asOf={today} daily={a.payFreq === 'daily'} broker={broker}
    targets={targets} canSave={canSave} save={saveReturnTargets} accountId={a.id} mca={a.mode === 'mca'} oneTime={a.product === 'mca'} />;
}

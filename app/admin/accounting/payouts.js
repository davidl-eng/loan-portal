import Link from 'next/link';
import { money, fdate } from '@/lib/fmt';
import { nextBizDay } from '@/lib/ach.mjs';
import { syndicationRows, payoutsFor, payWeek, payoutByDeal } from '@/lib/syndication.mjs';
import { ExcelButton } from './client';

const METHOD = { ach: 'ACH', wire: 'Wire', check: 'Check' };
const H = (v) => ({ value: v, fontWeight: 'bold' });
const C = (v) => ({ value: v, ...(typeof v === 'number' ? { format: '$#,##0.00' } : {}) });

// Every syndicator's payout for one pay day, in one sheet: what goes out Wednesday and how.
export async function WeeklyPayouts({ sb, list, q, today }) {
  const { pay, weekEnding } = payWeek(/^\d{4}-\d{2}-\d{2}$/.test(q.pay || '') ? q.pay : today);
  const [{ data: synds }, { data: brokers }, { data: parts }, { data: payouts }, { data: contribs }, { data: floats }, { data: settings }, { data: banks }] = await Promise.all([
    sb.from('syndicators').select('*').order('name'), sb.from('brokers').select('*'), sb.from('participations').select('*'),
    sb.from('payouts').select('*'), sb.from('contribution_payments').select('*'), sb.from('float_fees').select('*'),
    sb.from('syndication_settings').select('*').eq('id', 1).maybeSingle(), sb.from('partner_bank_accounts').select('syndicator_id,bank_name,last4').eq('active', true)]);
  const S = synds || [], P = payouts || [];
  const memo = {}; const rowsAt = (d) => (memo[d] ||= syndicationRows(list, parts || [], S, brokers || [], d).rows);
  const cur = P.filter((p) => p.week_ending === weekEnding);
  const usable = (floats || []).filter((f) => f.status === 'approved' && (!f.payout_id || cur.some((p) => p.id === f.payout_id))).map((f) => ({ ...f, payout_id: null }));
  const calc = payoutsFor(weekEnding, rowsAt(weekEnding), S, { payouts: P, contributions: contribs || [], floatFees: usable, settings: settings || {}, rowsAt });
  const saved = Object.fromEntries(cur.map((p) => [p.syndicator_id, p]));
  const bankOf = Object.fromEntries((banks || []).filter((b) => b.syndicator_id).map((b) => [b.syndicator_id, b]));

  const rows = calc.map((p) => {
    const s = S.find((x) => x.id === p.syndicatorId) || {}, sv = saved[p.syndicatorId];
    const amount = sv ? Number(sv.net) : Math.max(0, p.net);
    const last = P.filter((x) => x.syndicator_id === p.syndicatorId && x.week_ending < weekEnding).reduce((m, x) => (x.week_ending > m ? x.week_ending : m), '');
    const deals = p.basis === 'fixed_rate' ? [] : payoutByDeal(rowsAt(weekEnding), last ? rowsAt(last) : [], p.syndicatorId);
    const held = [p.floatFee > 0.004 && `float fee ${money(p.floatFee)}`, p.mgmtFee > 0.004 && `management fee ${money(p.mgmtFee)}`, p.withheld > 0.004 && `${money(p.withheld)} withheld toward an unpaid contribution`].filter(Boolean).join(', ');
    const why = p.due === false ? `not a pay week (${s.pay_freq})` : p.available < 0 ? `${money(-p.available)} owed back` : held ? (amount <= 0.004 ? 'all held: ' : 'less ') + held : amount <= 0.004 ? 'nothing collected since last payout' : '';
    const method = amount > 0.004 ? METHOD[s.payout_method || 'ach'] : 'No Pay';
    const bk = bankOf[p.syndicatorId];
    return { p, s, sv, amount, deals, why, method, bank: bk ? `${bk.bank_name || 'Bank'} ••${bk.last4 || '??'}` : '' };
  }).sort((a, b) => (b.amount > 0.004) - (a.amount > 0.004) || a.p.name.localeCompare(b.p.name));

  const tot = (m) => rows.filter((r) => !m || r.method === m).reduce((t, r) => t + r.amount, 0);
  const count = (m) => rows.filter((r) => r.method === m).length;
  const xl = [
    { sheet: 'Payouts', data: [[H('Syndicate'), H('Sum of Balance'), H('Payout Status'), H('Deals'), H('Bank on file'), H('Saved'), H('Note')],
      ...rows.map((r) => [r.p.name, r.amount, r.method, r.deals.length, r.bank, r.sv ? (r.sv.status === 'paid' ? `Paid ${r.sv.paid_date || ''}` : 'Draft') : 'Not saved', r.why].map(C)),
      [H('Grand Total'), { value: tot(), format: '$#,##0.00', fontWeight: 'bold' }, C(''), C(''), C(''), C(''), C('')]] },
    { sheet: 'By deal', data: [[H('Syndicate'), H('Deal ID'), H('Business'), H('Collected (their share)'), H('Servicing fee'), H('Trailing commission'), H('Net')],
      ...rows.flatMap((r) => r.deals.map((d) => [r.p.name, d.dealId, d.name, d.gross, d.fee, d.trailing, d.net].map(C)))] }];

  return (<div className="grid" style={{ marginTop: 14 }}>
    <div className="card"><form className="row" style={{ gap: 8, alignItems: 'end', flexWrap: 'wrap' }}><input type="hidden" name="tab" value="payouts" />
      <div><label>Pay day (Wednesday)</label><input type="date" name="pay" defaultValue={pay} /></div><button className="btn">Show</button><span className="sp" />
      <ExcelButton name={`Syndication payouts ${pay}`} sheets={xl} /></form>
      <p className="sub small" style={{ marginTop: 8 }}>Payouts sent <b>Wednesday {fdate(pay)}</b>, arriving about <b>{fdate(nextBizDay(pay))}</b>, for payments cleared through <b>Friday {fdate(weekEnding)}</b>. Each amount is the syndicator's share of collections across all their deals, less servicing fee, trailing commission, approved float fees and any contribution withheld, less what they've already been paid. Any date you pick moves to the next Wednesday.</p></div>
    <div className="grid g6">
      <div className="card kpi"><div className="l">Total going out</div><div className="v">{money(tot())}</div><div className="s">{rows.filter((r) => r.amount > 0.004).length} of {rows.length} syndicators</div></div>
      <div className="card kpi"><div className="l">ACH</div><div className="v">{money(tot('ACH'))}</div><div className="s">{count('ACH')} payees</div></div>
      <div className="card kpi"><div className="l">Wire</div><div className="v">{money(tot('Wire'))}</div><div className="s">{count('Wire')} payees</div></div>
      <div className="card kpi"><div className="l">Check</div><div className="v">{money(tot('Check'))}</div><div className="s">{count('Check')} payees</div></div>
    </div>
    <div className="card" style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Syndicate</th><th className="num">Amount this week</th><th>Payout status</th><th className="num">Deals</th><th>Bank on file</th><th>Saved</th></tr></thead><tbody>
      {rows.map((r) => <tr key={r.p.syndicatorId}>
        <td><Link href={`/admin/syndication/partner?kind=syndicator&id=${r.p.syndicatorId}`}><b>{r.p.name}</b></Link>{r.why && <div className="sub small">{r.why}</div>}
          {r.deals.length > 0 && <details><summary className="small">by deal</summary><table className="tight small"><tbody>{r.deals.map((d) => <tr key={d.accountId}><td><Link href={`/admin/accounts/${d.accountId}/investor/${r.p.syndicatorId}`}>{d.dealId}</Link> {d.name}</td><td className="num">{money(d.net)}</td></tr>)}</tbody></table></details>}</td>
        <td className="num"><b>{money(r.amount)}</b></td>
        <td>{r.method === 'No Pay' ? <span className="tag">No Pay</span> : <span className="tag ok">{r.method}</span>}</td>
        <td className="num">{r.deals.length || ''}</td>
        <td>{r.bank || (r.method === 'ACH' || r.method === 'Wire' ? <span className="tag warn">missing</span> : '')}</td>
        <td>{r.sv ? (r.sv.status === 'paid' ? <span className="tag ok">Paid {fdate(r.sv.paid_date)}</span> : <span className="tag warn">Draft</span>) : <span className="small">not saved</span>}</td></tr>)}
      {!rows.length && <tr><td colSpan={6} className="empty">No syndicators on any deal yet.</td></tr>}
      {rows.length > 0 && <tr><td><b>Grand total</b></td><td className="num"><b>{money(tot())}</b></td><td colSpan={4} /></tr>}</tbody></table>
      <p className="sub small" style={{ marginTop: 10 }}>To lock these in, save them as drafts and mark them paid (or send the ACH ones) on <Link href={`/admin/syndication?tab=payouts&week=${weekEnding}`}>Syndication → Weekly payouts, week ending {fdate(weekEnding)}</Link>. Once saved, this sheet shows the saved amounts.</p></div>
  </div>);
}

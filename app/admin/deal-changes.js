import Link from 'next/link';
import { compute } from '@/lib/engine.mjs';
import { bankMap, dailyData, nextBizDay } from '@/lib/ach.mjs';
import { money, fdate, todayNY } from '@/lib/fmt';
import { KIND, stepText, byStep } from '@/lib/instrtext.mjs';

const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

// Every deal's debit instructions in one place: the debits they change over the next two weeks, and the log of who asked
// for what (grouped by the set of steps entered together). Used on Accounting -> Debit changes and on the Deal changes page.
export default async function DealChanges({ sb, list, userId, mine, base, days = 10 }) {
  const [{ data: ins }, { data: bk }] = await Promise.all([
    sb.from('debit_instructions').select('*').order('created_at', { ascending: false }).limit(500),
    sb.from('account_bank_display').select('id,account_id,bank_name,last4,nickname,is_primary')]);
  const deals = Object.fromEntries(list.map(({ a }) => [a.id, a]));
  const label = Object.fromEntries((bk || []).map((b) => [b.id, `${b.nickname ? b.nickname + ' · ' : ''}${b.bank_name || 'Bank'} ••${b.last4 || '??'}${b.is_primary ? ' (primary)' : ''}`]));
  const banks = bankMap(bk);
  const all = (ins || []).filter((x) => deals[x.account_id]);
  const cancelled = Object.fromEntries(all.filter((x) => x.kind === 'cancel').map((x) => [x.cancels, x]));
  const shown = mine ? all.filter((x) => x.requested_by === userId) : all;

  // upcoming: each business day, what each deal with active instructions will be debited, against what it would have been
  const sub = list.filter(({ a }) => (a.changes || []).length), plain = sub.map(({ a, c }) => ({ a: { ...a, changes: [] }, c }));
  const at = (a, d) => compute(a, d); const up = [];
  let D = todayNY();
  for (let k = 0; k < days && sub.length; k++) {
    const R = dailyData(sub, D, false, banks, at), B = dailyData(plain, D, false, banks, at);
    const was = Object.fromEntries(B.deals.map((d) => [d.id, d.debit]));
    for (const d of R.deals) if ((d.debit > 0.004 || (was[d.id] || 0) > 0.004) && (d.instr || Math.abs(d.debit - (was[d.id] || 0)) > 0.004)) up.push({ E: R.E, d, was: was[d.id] || 0 });
    D = R.E;
  }

  // the log, one entry per set of steps entered together
  const groups = []; const seen = {};
  for (const x of shown) { const key = x.set_id || x.id; if (seen[key]) { seen[key].steps.push(x); continue; } seen[key] = { key, first: x, steps: [x] }; groups.push(seen[key]); }
  groups.forEach((g) => g.steps.sort(byStep));
  const tab = (w, t) => <Link className={(w === 'mine') === !!mine ? 'on' : ''} href={`${base}${base.includes('?') ? '&' : '?'}who=${w}`}>{t}</Link>;
  return (<div className="grid">
    <div className="card" style={{ overflowX: 'auto' }}><h3>Debits changed by instructions · next {days} business days</h3>
      <p className="sub small">What each deal will actually be debited, and from which account, against its normal payment. These are the amounts and accounts the daily cash report and the ACH file use.</p>
      <table className="tight"><thead><tr><th>Debit date</th><th>Deal</th><th className="num">Normal payment</th><th className="num">Will debit</th><th>From account</th><th>Why</th></tr></thead><tbody>
        {up.map(({ E, d, was }, i) => <tr key={i}><td className="nw">{day(E)}</td><td><Link href={`/admin/accounts/${d.id}#instructions`}>{d.dealId}</Link> <span className="small">{d.name}</span></td>
          <td className="num">{money(was)}</td><td className="num"><b>{d.debit > 0.004 ? money(d.debit) : 'Skipped'}</b></td>
          <td className="small">{d.debit > 0.004 ? d.bank || <span className="tag bad">no account</span> : ''}</td><td className="small">{d.instr || 'changed earlier by an instruction'}</td></tr>)}
        {!up.length && <tr><td colSpan={6} className="empty">No upcoming debits are changed by instructions.</td></tr>}</tbody></table></div>
    <div className="card" style={{ overflowX: 'auto' }}><h3>Instruction log</h3>
      <div className="seg" style={{ margin: '6px 0 10px' }}>{tab('all', 'Everyone')}{tab('mine', 'Entered by me')}</div>
      <p className="sub small">Permanent: each step shows who entered it and when, and none can be edited or deleted. A cancellation is its own entry.</p>
      <table className="tight"><thead><tr><th>Entered</th><th>By</th><th>Deal</th><th>Steps</th><th>Reason</th></tr></thead><tbody>
        {groups.map((g) => { const a = deals[g.first.account_id]; return <tr key={g.key}>
          <td className="small nw">{when(g.first.created_at)}</td><td className="small">{g.first.requested_email || 'unknown'}</td>
          <td className="nw"><Link href={`/admin/accounts/${g.first.account_id}#instructions`}>{a?.dealId}</Link><div className="small">{a?.name}</div></td>
          <td><ol style={{ margin: 0, paddingLeft: 18 }}>{g.steps.map((x) => { const cx = cancelled[x.id];
            const t = x.kind === 'cancel' ? (() => { const o = all.find((y) => y.id === x.cancels); return o ? `${KIND[o.kind]}: ${stepText(o, label)}` : 'an earlier instruction'; })() : stepText(x, label);
            return <li key={x.id} className="small" style={cx ? { color: 'var(--sub, #667085)' } : undefined}><b>{x.kind === 'cancel' ? 'Cancelled' : KIND[x.kind]}:</b> {t}
              {cx ? <> <span className="tag">cancelled {fdate(cx.created_at.slice(0, 10))} by {cx.requested_email}</span></> : x.kind !== 'cancel' ? <> <span className="tag ok">active</span></> : null}</li>; })}</ol></td>
          <td className="small">{g.first.note}</td></tr>; })}
        {!groups.length && <tr><td colSpan={5} className="empty">{mine ? 'You have not entered any instructions.' : 'No instructions yet.'}</td></tr>}</tbody></table></div>
  </div>);
}

import Link from 'next/link';
import { compute } from '@/lib/engine.mjs';
import { dailyData, nextBizDay } from '@/lib/ach.mjs';
import { money, fdate } from '@/lib/fmt';
import { taskRows, currentDebit } from '@/lib/tasks.mjs';
import { regularOf } from '@/lib/instrtext.mjs';
import { effectiveRows } from '@/lib/changes.mjs';
import { ExcelButton } from './accounting/client';

const back = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const shortDay = (t) => new Date(t).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', year: 'numeric' });

// The underwriters' Tasks sheet, kept by the portal: built from the instructions, and marked Completed from what actually happened.
export default function DealTasks({ all, cancelled, list, label, banks, today, show, href }) {
  const deals = Object.fromEntries(list.map((r) => [r.a.id, r]));
  // per deal, the steps as the schedule uses them (a later resume ends earlier steps), so no task is listed for a restart that won't happen
  const byDeal = {}; for (const x of all) (byDeal[x.account_id] ||= []).push(x);
  const steps = Object.values(byDeal).flatMap((rs) => effectiveRows(rs));
  const norm = {}; const normalOf = (id) => (norm[id] ??= regularOf(deals[id].a, today).normal);
  const seenT = new Set();
  const rows = taskRows(steps, deals, label, normalOf).filter((r) => { const k = `${r.accountId}|${r.due}|${r.text}`; if (seenT.has(k)) return false; seenT.add(k); return true; });
  // what each deal should be debited on each task date (daily cash report logic, instructions applied)
  const exp = {};
  for (const T of [...new Set(rows.map((r) => r.due))]) {
    let D = back(T, 1), k = 0; while (nextBizDay(D) !== T && k++ < 6) D = back(D, 1);
    if (nextBizDay(D) !== T) continue;
    // as if nothing had been initiated for T yet, so an existing debit is compared with what it should be
    const sub = [...new Set(rows.filter((r) => r.due === T).map((r) => r.accountId))].map((id) => deals[id]).map(({ a, c }) => ({ a: { ...a, payments: a.payments.filter((p) => !(p.status === 'pending' && p.date >= T)) }, c }));
    for (const d of dailyData(sub, D, false, banks, (a, x) => compute(a, x)).deals) exp[`${d.id}|${T}`] = d;
  }
  const state = (r) => {
    const a = deals[r.accountId].a, d = exp[`${r.accountId}|${r.due}`];
    if (!d) return { t: 'Completed', c: 'ok', w: 'not a banking day' };
    const p = a.payments.find((x) => x.date === r.due && x.method === 'ACH' && x.status !== 'reversed');
    const future = r.due > today;
    if (d.debit <= 0.004) return p ? { t: 'Incomplete', c: 'bad', w: `a ${money(p.amount)} debit was created for a paused day` } : future ? { t: 'Scheduled', c: '', w: 'the daily cash report will leave it out' } : { t: 'Completed', c: 'ok', w: 'no debit went out' };
    if (!p) return future ? { t: 'Scheduled', c: '', w: `the daily cash report will show ${money(d.debit)}${(d.bank || '').match(/••\w+/) ? ' from ' + d.bank.match(/••\w+/)[0] : ''}` } : { t: 'Incomplete', c: 'bad', w: `no debit was created (should be ${money(d.debit)})` };
    const w = [Math.abs(p.amount - d.debit) > 0.004 ? `debit is ${money(p.amount)}, should be ${money(d.debit)}` : '', d.bankId && p.bankId && p.bankId !== d.bankId ? 'debit is from a different account' : ''].filter(Boolean).join('; ');
    if (w) return { t: 'Incomplete', c: 'bad', w };
    return { t: 'Completed', c: 'ok', w: p.status === 'returned' ? `bounced ${p.retCode || ''}`.trim() : p.status === 'cleared' ? 'cleared' : 'debit created' };
  };
  const from = back(today, 14);
  const withState = rows.filter((r) => show === 'all' || r.due >= from).map((r) => ({ ...r, s: state(r) }));
  const shown = show === 'all' ? withState : withState.filter((r) => r.s.t !== 'Completed');
  const n = (t) => withState.filter((r) => r.s.t === t).length;
  const xl = [{ sheet: 'Tasks', data: [['Task Due Date', 'Deal Name', 'Deal ID', 'Current/Most Recent Debit Status', 'Task Description', 'Complete', 'Task Creation Date', 'Entered by', 'Reason'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...withState.map((r) => [fdate(r.due), r.name, r.dealId, currentDebit(deals[r.accountId].a, normalOf(r.accountId)), r.text, r.s.t, shortDay(r.created), r.by || '', r.note || ''])] }];
  return (<div className="card" id="tasks" style={{ overflowX: 'auto' }}>
    <div className="row"><h3 style={{ margin: 0 }}>Task list</h3><span className="sub small" style={{ marginLeft: 8 }}>{n('Incomplete')} incomplete · {n('Scheduled')} scheduled · {n('Completed')} completed</span><div className="sp" />
      <div className="seg" style={{ marginLeft: 0 }}><Link href={href('open')} className={show !== 'all' ? 'on' : ''}>Open</Link><Link href={href('all')} className={show === 'all' ? 'on' : ''}>All</Link></div>
      <ExcelButton name={`Tasks ${today}`} sheets={xl} /></div>
    <p className="sub small">One task for each thing that has to happen on a date, including the restart when a change ends, like the Tasks sheet. Nobody ticks them off: <b>Completed</b> means the debit that day matched the instruction (or nothing went out on a paused day), <b>Incomplete</b> means it didn't, <b>Scheduled</b> means it's coming and the daily cash report will apply it. {show === 'all' ? 'Showing every task.' : 'Showing incomplete and scheduled tasks from the last two weeks on.'}</p>
    <table className="tight"><thead><tr><th>Task due</th><th>Deal name</th><th>Deal ID</th><th>Current debit</th><th>Task</th><th>Complete</th><th>Created</th><th>By</th></tr></thead><tbody>
      {shown.map((r, i) => <tr key={i} title={r.note ? `Reason: ${r.note}` : undefined}>
        <td className="nw">{fdate(r.due)}</td><td>{r.name}</td><td className="nw"><Link href={`/admin/accounts/${r.accountId}#instructions`}>{r.dealId}</Link></td>
        <td className="small nw">{currentDebit(deals[r.accountId].a, normalOf(r.accountId))}</td><td className="small">{r.text}</td>
        <td className="small nw"><span className={`tag ${r.s.c}`}>{r.s.t}</span>{r.s.w && <div className="sub">{r.s.w}</div>}</td>
        <td className="small nw">{shortDay(r.created)}</td><td className="small nw">{String(r.by || '').split('@')[0]}</td></tr>)}
      {!shown.length && <tr><td colSpan={8} className="empty">{show === 'all' ? 'No tasks yet.' : 'Nothing open. Every task so far is completed.'}</td></tr>}</tbody></table>
  </div>);
}

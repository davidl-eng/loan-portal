import { instrRecipients } from '@/lib/notify';
import Link from 'next/link';
import { conflicts } from '@/lib/changes.mjs';
import { compute } from '@/lib/engine.mjs';
import { bankMap, dailyData, nextBizDay } from '@/lib/ach.mjs';
import { money, fdate, todayNY } from '@/lib/fmt';
import { KIND, SHORT, stepText, stepDates, shortBank, byName, byStep, regularOf } from '@/lib/instrtext.mjs';
import { addInstructionSet } from './actions';
import InstrSteps from './accounts/[id]/instr-steps';
import DebitCalendar from './debit-calendar';
import ChangesCalendar from './changes-calendar';
import DealTasks from './deal-tasks';

const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });
const day = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

// Every deal's debit instructions in one place: the debits they change over the next two weeks, and the log of who asked
// for what (grouped by the set of steps entered together). Used on Accounting -> Debit changes and on the Deal changes page.
export default async function DealChanges({ sb, list, userId, mine, base, days = 10, q = {}, canAdd = false }) {
  const [{ data: ins }, { data: bk }, { data: bt }] = await Promise.all([
    sb.from('debit_instructions').select('*').order('created_at', { ascending: false }).limit(500),
    sb.from('account_bank_display').select('id,account_id,bank_name,last4,nickname,is_primary'),
    sb.from('ach_batches').select('id,status,created_at,sent_at,effective')]);
  const batch = Object.fromEntries((bt || []).map((b) => [b.id, b]));
  const deals = Object.fromEntries(list.map(({ a }) => [a.id, a]));
  const label = Object.fromEntries((bk || []).map((b) => [b.id, `${b.nickname ? b.nickname + ' · ' : ''}${b.bank_name || 'Bank'} ••${b.last4 || '??'}${b.is_primary ? ' (primary)' : ''}`]));
  const banks = bankMap(bk);
  const all = (ins || []).filter((x) => deals[x.account_id]);
  const ctxM = {}; const ctxOf = (id) => (ctxM[id] ||= deals[id] ? regularOf(deals[id], todayNY()) : {});
  const cancelled = Object.fromEntries(all.filter((x) => x.kind === 'cancel').map((x) => [x.cancels, x]));
  const shown = mine ? all.filter((x) => x.requested_by === userId) : all;

  // upcoming: each business day, what each deal with active instructions will be debited, against what it would have been
  const sub = list.filter(({ a }) => (a.changes || []).length), plain = sub.map(({ a, c }) => ({ a: { ...a, changes: [] }, c }));
  const at = (a, d) => compute(a, d); const up = [];
  const today = todayNY(); let D = today;
  for (let k = 0; k < 6; k++) { let n = new Date(D + 'T12:00:00Z'); do n = new Date(n - 864e5); while ([0, 6].includes(n.getUTCDay())); D = n.toISOString().slice(0, 10); }
  for (let k = 0; k < days + 5 && sub.length; k++) {
    const R = dailyData(sub, D, false, banks, at), B = dailyData(plain, D, false, banks, at);
    const was = Object.fromEntries(B.deals.map((d) => [d.id, d.debit]));
    for (const d of R.deals) if ((d.debit > 0.004 || (was[d.id] || 0) > 0.004) && (d.instr || Math.abs(d.debit - (was[d.id] || 0)) > 0.004)) up.push({ E: R.E, d, was: was[d.id] || 0 });
    D = R.E;
  }

  // where each changed debit stands: created from the daily cash report, in an ACH file, sent to the bank, cleared or bounced
  const fd2 = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
  const status = (E, d) => {
    if (d.debit <= 0.004) return { t: E < today ? 'Skipped' : 'Will be skipped', c: '' };
    const p = deals[d.id].payments.find((x) => x.date === E && x.method === 'ACH' && x.status !== 'reversed');
    if (!p) return E < today ? { t: 'No debit was created', c: 'bad', w: 'check the daily cash report for that day' } : { t: 'Not created yet', c: '', w: 'goes out from the daily cash report' };
    const w = [Math.abs(p.amount - d.debit) > 0.004 ? `debit is ${money(p.amount)}, instruction says ${money(d.debit)}` : '', d.bankId && p.bankId && p.bankId !== d.bankId ? 'debit is from a different account' : ''].filter(Boolean).join('; ');
    if (p.status === 'cleared') return { t: 'Cleared', c: 'ok', w };
    if (p.status === 'returned') return { t: `Bounced ${p.retCode || ''}`, c: 'bad', w };
    const b = p.batchId && batch[p.batchId];
    if (b?.status === 'sent') return { t: `Sent to bank ${fd2(b.sent_at || b.created_at)}`, c: 'ok', w };
    if (b && b.status !== 'void') return { t: `In ACH file ${fd2(b.created_at)}, not marked sent`, c: '', w };
    return { t: 'Debit created, not in an ACH file yet', c: '', w };
  };

  // the log, one entry per set of steps entered together
  const groups = []; const seen = {};
  for (const x of shown) { const key = x.set_id || x.id; if (seen[key]) { seen[key].steps.push(x); continue; } seen[key] = { key, first: x, steps: [x] }; groups.push(seen[key]); }
  groups.forEach((g) => g.steps.sort(byStep));
  const tab = (w, t) => <Link className={(w === 'mine') === !!mine ? 'on' : ''} href={`${base}${base.includes('?') ? '&' : '?'}who=${w}`}>{t}</Link>;
  const sel = canAdd && q.deal && deals[q.deal];
  let form = null;
  if (sel) {
    const banks = (bk || []).filter((b) => b.account_id === sel.id).sort((x, y) => (y.is_primary ? 1 : 0) - (x.is_primary ? 1 : 0));
    form = <InstrSteps recipients={await instrRecipients([sel.underwriterEmail])} action={addInstructionSet} accountId={sel.id} today={today} ctx={ctxOf(sel.id)} bounce={q.bounce || ''} back={base}
      banks={banks.map((b) => ({ id: b.id, label: label[b.id] }))}
      returned={sel.payments.filter((p) => p.status === 'returned').sort((x, y) => (x.date < y.date ? 1 : -1)).map((p) => ({ id: p.id, label: `${fdate(p.date)} · ${money(p.amount)} · ${p.retCode || 'returned'}` }))} />;
  }
  const [path, qs] = base.split('?'), keep = new URLSearchParams(qs || '');
  return (<div className="grid" id="changes">
    {q.err && <div className="err">{q.err}</div>}{q.ok && <div className="note">{q.ok}</div>}
    {canAdd && <div className="card"><h3>Enter a deal change</h3>
      <form method="get" action={path} className="row" style={{ gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
        {[...keep].filter(([k]) => k !== 'deal').map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <div style={{ minWidth: 320 }}><label>Deal</label><select name="deal" defaultValue={sel?.id || ''} required><option value="">Pick a deal…</option>
          {list.filter(({ a }) => a.status !== 'closed').sort((x, y) => x.a.dealId.localeCompare(y.a.dealId)).map(({ a }) => <option key={a.id} value={a.id}>{a.dealId} · {a.name}</option>)}</select></div>
        <button className="btn">{sel ? 'Switch deal' : 'Open'}</button>
        {sel && <Link className="small" href={`/admin/accounts/${sel.id}#instructions`}>Open {sel.dealId}'s page</Link>}</form>
      {sel ? <>{form}<div style={{ marginTop: 14 }}><b>{sel.dealId} payment calendar</b> <span className="sub small">· with every active instruction applied</span><DebitCalendar a={sel} banks={banks} today={today} /></div></> : <div className="sub small" style={{ marginTop: 6 }}>Pick the deal, then enter one or more steps: skip payments, change the amount, a one-time debit, or switch the account debited. Saving updates the schedule and the debit list and emails accounting and underwriting.</div>}
    </div>}
    {(() => {
      const byDeal = {}; for (const x of all) (byDeal[x.account_id] ||= []).push(x);
      const found = Object.entries(byDeal).map(([id, rs]) => ({ id, c: conflicts(rs, [...(ctxOf(id).dates || []), ...rs.filter((x) => x.kind === 'extra').map((x) => x.start_date)].filter((d) => d >= todayNY())) })).filter((x) => x.c.length);
      if (!found.length) return null;
      const when2 = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      return <div className="card" style={{ marginTop: 12, borderColor: '#f04438', background: '#fef3f2' }}><b>Conflicting instructions on {found.length} deal{found.length === 1 ? '' : 's'}</b>
        <div className="sub small">Instructions entered at different times set the same payment. The one entered last is what gets debited. Cancel the one that's wrong on the deal's Debit instructions.</div>
        {found.map(({ id, c }) => <div key={id} style={{ marginTop: 8 }}><Link href={`/admin/accounts/${id}#instructions`}><b>{deals[id].dealId} {deals[id].name}</b></Link>
          {c.map((k) => <div key={k.key} className="small" style={{ marginTop: 4 }}>{fdate(k.from)}{k.to !== k.from ? ` – ${fdate(k.to)}` : ''} ({k.n} payment{k.n === 1 ? '' : 's'}), {k.dim === 'pay' ? 'the amount' : 'the account'} is set by:
            <ul style={{ margin: '2px 0 0 18px' }}>{k.steps.map((x) => <li key={x.id}>{stepText(x, label, ctxOf(id))} <span className="sub">entered {when2(x.created_at)}{x.requested_email ? ` by ${x.requested_email.split('@')[0]}` : ''}</span>{x.id === k.wins.id ? <b> ← used</b> : ''}</li>)}</ul></div>)}</div>)}</div>;
    })()}
    <DealTasks all={all} cancelled={cancelled} list={list} label={label} banks={banks} today={today} show={q.tasks}
      href={(t) => { const u = new URLSearchParams(keep); if (t === 'all') u.set('tasks', 'all'); else u.delete('tasks'); return `${path}?${u}#tasks`; }} />
    <details className="card" open><summary><h3 style={{ display: 'inline' }}>Calendar of all deal changes</h3> <span className="sub small">· every deal with an active instruction</span></summary>
      <ChangesCalendar list={list} banks={banks} today={today} /></details>
    <div className="card" style={{ overflowX: 'auto' }}><h3>Debits changed by instructions · last week and next {days} business days</h3>
      <p className="sub small">What each deal will actually be debited, and from which account, against its normal payment. These are the amounts and accounts the daily cash report and the ACH file use. Status shows whether each one has been created, put in an ACH file, sent to the bank, and how it came back.</p>
      <table className="tight"><thead><tr><th>Debit date</th><th>Deal</th><th className="num">Normal payment</th><th className="num">Will debit</th><th>From account</th><th>Why</th><th>Status</th></tr></thead><tbody>
        {up.map(({ E, d, was }, i) => { const st = status(E, d); return <tr key={i} style={E < today ? { color: 'var(--sub, #667085)' } : undefined}><td className="nw">{day(E)}</td><td><Link href={`/admin/accounts/${d.id}#instructions`}>{d.dealId}</Link> <span className="small">{d.name}</span></td>
          <td className="num">{money(was)}</td><td className="num"><b>{d.debit > 0.004 ? money(d.debit) : 'Skipped'}</b></td>
          <td className="small">{d.debit > 0.004 ? d.bank || <span className="tag bad">no account</span> : ''}</td><td className="small">{d.instr || 'changed earlier by an instruction'}</td>
          <td className="small"><span className={`tag ${st.c}`}>{st.t}</span>{st.w && <div className="sub">{st.w}</div>}</td></tr>; })}
        {!up.length && <tr><td colSpan={7} className="empty">No upcoming debits are changed by instructions.</td></tr>}</tbody></table></div>
    <div className="card" style={{ overflowX: 'auto' }}><h3>Instruction log</h3>
      <div className="seg" style={{ margin: '6px 0 10px' }}>{tab('all', 'Everyone')}{tab('mine', 'Entered by me')}</div>
      <p className="sub small">Permanent: each step shows who entered it and when, and none can be edited or deleted. A cancellation is its own entry.</p>
      <table className="tight"><thead><tr><th>Entered</th><th>Deal</th><th>Instruction</th><th>Dates</th><th className="num">Amount</th><th>Account</th><th>By</th><th>Reason</th><th>Status</th></tr></thead><tbody>
        {groups.flatMap((g) => g.steps.map((x, n) => { const a = deals[x.account_id]; const cx = cancelled[x.id]; const o = x.kind === 'cancel' ? all.find((y) => y.id === x.cancels) : null;
          const tip = `${x.kind === 'cancel' ? (o ? `Cancels: ${stepText(o, label, ctxOf(o.account_id))}` : 'Cancels an earlier instruction') : stepText(x, label, ctxOf(x.account_id))}${g.first.note ? ` Reason: ${g.first.note}` : ''}`;
          return <tr key={x.id} title={tip} style={{ ...(cx || x.kind === 'cancel' ? { color: 'var(--sub, #667085)' } : {}), ...(n === 0 ? { borderTop: '2px solid var(--line)' } : {}) }}>
            <td className="small nw" title={when(x.created_at)}>{n === 0 ? new Date(x.created_at).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' }) : ''}</td>
            <td className="nw">{n === 0 && <Link href={`/admin/accounts/${x.account_id}#instructions`}>{a?.dealId}</Link>}</td>
            <td className="nw"><b>{SHORT[x.kind]}</b>{o && <span className="small"> {SHORT[o.kind].toLowerCase()} {stepDates(o)}</span>}</td>
            <td className="small nw">{x.kind === 'cancel' ? '' : stepDates(x)}</td>
            <td className="num nw">{x.amount != null && x.kind !== 'cancel' ? money(Number(x.amount)) : ''}</td>
            <td className="small nw">{x.bank_account_id ? shortBank(label[x.bank_account_id]) || 'other' : ''}</td>
            <td className="small nw">{n === 0 ? byName(x.requested_email) : ''}</td>
            <td className="small" style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n === 0 ? g.first.note : ''}</td>
            <td className="small nw">{x.kind === 'cancel' ? '' : cx ? <span className="tag" title={`Cancelled ${when(cx.created_at)} by ${cx.requested_email}`}>Cancelled</span> : <span className="tag ok">Active</span>}</td></tr>; }))}
        {!groups.length && <tr><td colSpan={9} className="empty">{mine ? 'You have not entered any instructions.' : 'No instructions yet.'}</td></tr>}</tbody></table>
      {groups.length > 0 && <p className="sub small" style={{ marginTop: 6 }}>Steps entered together are grouped under one line. Hover over a row for the full wording and reason.</p>}</div>
  </div>);
}

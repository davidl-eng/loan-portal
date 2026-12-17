import { money, fdate } from '@/lib/fmt';
import { addInstruction, cancelInstruction } from '@/app/admin/actions';
import { Money, ConfirmButton } from '@/app/inputs';

const KIND = { skip: 'Skip payments', amount: 'Change payment amount', extra: 'One-time debit', cancel: 'Cancellation' };
const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });

// Debit instructions on one deal: a permanent log of who asked for what, and the form to add one.
export default async function Instructions({ sb, a, c, bounce, canAdd, today }) {
  const { data } = await sb.from('debit_instructions').select('*').eq('account_id', a.id).order('created_at', { ascending: false });
  const list = data || [];
  const cancelled = Object.fromEntries(list.filter((x) => x.kind === 'cancel').map((x) => [x.cancels, x]));
  const pay = Object.fromEntries(a.payments.map((p) => [p.id, p]));
  const returned = a.payments.filter((p) => p.status === 'returned').sort((x, y) => (x.date < y.date ? 1 : -1));
  const H = () => <input type="hidden" name="account_id" value={a.id} />;
  const what = (x) => x.kind === 'skip' ? `No debit ${fdate(x.start_date)}${x.end_date && x.end_date !== x.start_date ? ` to ${fdate(x.end_date)}` : ''}; later payments move back`
    : x.kind === 'amount' ? `Debit ${money(Number(x.amount))} per payment from ${fdate(x.start_date)}${x.end_date ? ` to ${fdate(x.end_date)}` : ' until further notice'}`
    : x.kind === 'extra' ? `Extra debit of ${money(Number(x.amount))} on ${fdate(x.start_date)}` : `Cancels the instruction of ${when(list.find((y) => y.id === x.cancels)?.created_at || x.created_at)}`;
  const next = c.nextDate ? `${fdate(c.nextDate)}, ${money(c.nextAmt)}` : 'none scheduled';
  return (<>
    <div className="sub small">Skip a payment, change the amount, or add a one-time debit (for example, re-debit a bounce). Each one is stamped with who entered it and when, and can't be edited or deleted: to undo one, cancel it, which is recorded too. The payment schedule, the customer's portal and the daily debit list (and so the ACH file) follow them straight away. Next payment now: <b>{next}</b>.</div>
    {canAdd && <form action={addInstruction} className="grid g2" style={{ marginTop: 10, maxWidth: 820 }}><H />
      <div><label>Instruction</label><select name="kind" defaultValue={bounce ? 'skip' : 'skip'}><option value="skip">Skip payments (they move to the end)</option><option value="amount">Change payment amount</option><option value="extra">One-time debit (e.g. re-debit a bounce)</option></select></div>
      <div><label>About a bounce (optional)</label><select name="payment_id" defaultValue={bounce || ''}><option value="">—</option>{returned.map((p) => <option key={p.id} value={p.id}>{fdate(p.date)} · {money(p.amount)} · {p.retCode || 'returned'}</option>)}</select></div>
      <div><label>From (or debit date)</label><input type="date" name="start" required defaultValue={today} /></div>
      <div><label>Through <span className="sub small">(skip / amount; blank amount = until further notice)</span></label><input type="date" name="end" /></div>
      <div><label>Or skip this many payments</label><input name="count" type="number" min="1" max="60" placeholder="e.g. 3" /></div>
      <div><label>Amount <span className="sub small">(amount change / one-time debit)</span></label><Money name="amount" /></div>
      <div style={{ gridColumn: '1 / -1' }}><label>Reason / instruction as given</label><input name="note" required maxLength={500} placeholder="e.g. Merchant called, slow week: skip next 3, re-debit the 12/15 bounce Friday" /></div>
      <div><button className="btn p">Add instruction</button></div></form>}
    <table className="tight" style={{ marginTop: 12 }}><thead><tr><th>Entered</th><th>By</th><th>Instruction</th><th>Bounce</th><th>Reason</th><th>Status</th><th /></tr></thead><tbody>
      {list.map((x) => { const cx = cancelled[x.id]; const b = x.payment_id && pay[x.payment_id];
        return <tr key={x.id} style={cx || x.kind === 'cancel' ? { color: 'var(--sub, #667085)' } : undefined}>
          <td className="small nw">{when(x.created_at)}</td><td className="small">{x.requested_email || 'unknown'}</td>
          <td><b>{KIND[x.kind]}</b><div className="small">{what(x)}</div></td>
          <td className="small">{b ? `${fdate(b.date)} ${money(b.amount)} ${b.retCode || ''}` : ''}</td><td className="small">{x.note}</td>
          <td className="small">{x.kind === 'cancel' ? '' : cx ? <>Cancelled {when(cx.created_at)} by {cx.requested_email}</> : <span className="tag ok">Active</span>}</td>
          <td>{canAdd && x.kind !== 'cancel' && !cx && <form action={cancelInstruction} className="row" style={{ gap: 4 }}><H /><input type="hidden" name="id" value={x.id} />
            <input name="note" required placeholder="Why cancel" style={{ width: 120 }} /><ConfirmButton className="btn s d" message="Cancel this instruction? The schedule goes back as if it hadn't been given. The cancellation is recorded with your name.">Cancel</ConfirmButton></form>}</td></tr>; })}
      {!list.length && <tr><td colSpan={7} className="empty">No instructions on this deal.</td></tr>}</tbody></table>
  </>);
}

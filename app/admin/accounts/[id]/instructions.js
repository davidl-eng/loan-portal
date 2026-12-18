import { money, fdate } from '@/lib/fmt';
import { addInstructionSet, cancelInstruction } from '@/app/admin/actions';
import InstrSteps from './instr-steps';
import DebitCalendar from '../../debit-calendar';
import { bankMap } from '@/lib/ach.mjs';
import { KIND, stepText, byStep, regularOf } from '@/lib/instrtext.mjs';
import { Money, ConfirmButton } from '@/app/inputs';

const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });

// Debit instructions on one deal: a permanent log of who asked for what, and the form to add one.
export default async function Instructions({ sb, a, c, bounce, canAdd, today }) {
  const { data } = await sb.from('debit_instructions').select('*').eq('account_id', a.id).order('created_at', { ascending: false });
  const list = (data || []).sort((x, y) => (x.created_at < y.created_at ? 1 : x.created_at > y.created_at ? -1 : byStep(x, y)));
  const { data: bk } = await sb.from('account_bank_display').select('id,account_id,bank_name,last4,nickname,is_primary').eq('account_id', a.id);
  const banks = (bk || []).sort((x, y) => (y.is_primary ? 1 : 0) - (x.is_primary ? 1 : 0));
  const label = Object.fromEntries(banks.map((b) => [b.id, `${b.nickname ? b.nickname + ' · ' : ''}${b.bank_name || 'Bank'} ••${b.last4 || '??'}${b.is_primary ? ' (primary)' : ''}`]));
  const setNo = {}; let k = 0; [...list].reverse().forEach((x) => { if (x.set_id && !setNo[x.set_id]) setNo[x.set_id] = ++k; });
  const inSet = (x) => x.set_id && list.filter((y) => y.set_id === x.set_id).length > 1;
  const cancelled = Object.fromEntries(list.filter((x) => x.kind === 'cancel').map((x) => [x.cancels, x]));
  const pay = Object.fromEntries(a.payments.map((p) => [p.id, p]));
  const returned = a.payments.filter((p) => p.status === 'returned').sort((x, y) => (x.date < y.date ? 1 : -1));
  const H = () => <input type="hidden" name="account_id" value={a.id} />;
  const ctx = regularOf(a, today);
  const what = (x) => x.kind === 'cancel' ? `Cancels the instruction of ${when(list.find((y) => y.id === x.cancels)?.created_at || x.created_at)}` : stepText(x, label, ctx);
  const next = c.nextDate ? `${fdate(c.nextDate)}, ${money(c.nextAmt)}` : 'none scheduled';
  return (<>
    <div className="sub small">Stop debits, change the payment, resume the regular payment, add a one-time debit (for example, re-debit a bounce), or debit another account, all picked from lists. Several steps can be saved together; accounting and underwriting get one email listing them. Each one is stamped with who entered it and when, and can't be edited or deleted: to undo one, cancel it, which is recorded too. The payment schedule, the customer's portal and the daily debit list (and so the ACH file) follow them straight away. Next payment now: <b>{next}</b>.</div>
    {canAdd && <InstrSteps action={addInstructionSet} accountId={a.id} today={today} ctx={ctx} bounce={bounce || ''}
      banks={banks.map((b) => ({ id: b.id, label: label[b.id] }))} returned={returned.map((p) => ({ id: p.id, label: `${fdate(p.date)} · ${money(p.amount)} · ${p.retCode || 'returned'}` }))} />}
    <details className="fold" open={(a.changes || []).length > 0} style={{ marginTop: 12 }}><summary className="small"><b>Payment calendar</b> <span className="sub">· with every active instruction applied</span></summary><DebitCalendar a={a} banks={bankMap(bk)} today={today} /></details>
    <table className="tight" style={{ marginTop: 12 }}><thead><tr><th>Entered</th><th>By</th><th>Instruction</th><th>Bounce</th><th>Reason</th><th>Status</th><th /></tr></thead><tbody>
      {list.map((x) => { const cx = cancelled[x.id]; const b = x.payment_id && pay[x.payment_id];
        return <tr key={x.id} style={cx || x.kind === 'cancel' ? { color: 'var(--sub, #667085)' } : undefined}>
          <td className="small nw">{when(x.created_at)}</td><td className="small">{x.requested_email || 'unknown'}</td>
          <td><b>{KIND[x.kind]}</b>{inSet(x) && <span className="tag" style={{ marginLeft: 6 }}>Set {setNo[x.set_id]}</span>}<div className="small">{what(x)}</div></td>
          <td className="small">{b ? `${fdate(b.date)} ${money(b.amount)} ${b.retCode || ''}` : ''}</td><td className="small">{x.note}</td>
          <td className="small">{x.kind === 'cancel' ? '' : cx ? <>Cancelled {when(cx.created_at)} by {cx.requested_email}</> : <span className="tag ok">Active</span>}</td>
          <td>{canAdd && x.kind !== 'cancel' && !cx && <form action={cancelInstruction} className="row" style={{ gap: 4 }}><H /><input type="hidden" name="id" value={x.id} />
            <input name="note" required placeholder="Why cancel" style={{ width: 120 }} /><ConfirmButton className="btn s d" message="Cancel this instruction? The schedule goes back as if it hadn't been given. The cancellation is recorded with your name.">Cancel</ConfirmButton></form>}</td></tr>; })}
      {!list.length && <tr><td colSpan={7} className="empty">No instructions on this deal.</td></tr>}</tbody></table>
  </>);
}

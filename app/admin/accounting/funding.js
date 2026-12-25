import Link from 'next/link';
import { money, fdate } from '@/lib/fmt';
import { SPEEDS, nextRun, runsLabel } from '@/lib/funding.mjs';
import { markDisbursed } from '../actions';
import { saveFundingSettings } from './actions';

const when = (t) => (t ? new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '');

// Every booked draw not funded yet, by how fast it has to go out. ACH ones go into the NACHA file from ACH batches;
// wires are sent from the bank and marked funded here with the wire reference.
export default async function FundingQueue({ sb, list, s, canEdit }) {
  const { data: banks } = await sb.from('bank_accounts').select('account_id,bank_name,last4').eq('active', true).eq('is_primary', true);
  const bank = Object.fromEntries((banks || []).map((b) => [b.account_id, b]));
  const rows = list.flatMap(({ a, c }) => a.draws.filter((d) => !d.disbursed).map((d) => ({ a, d, net: c.perDraw[d.id]?.net || 0, n: a.draws.indexOf(d) + 1, b: bank[a.id] })));
  const groups = [['wire', 'Rush wires: send now from the bank, then mark funded'], ['now', 'Fund now: build an ACH file for these right away'],
    ['run', `Next funding run: ${nextRun(s?.funding_runs)}`], [null, 'Booked but not sent to funding yet (waiting on underwriting)']];
  const total = (k) => rows.filter((r) => (r.d.fundSpeed || null) === k).reduce((t, r) => t + r.net, 0);
  return (<>
    <div className="grid g4">
      {groups.map(([k, l]) => <div key={String(k)} className="card kpi"><div className="l">{k ? SPEEDS[k].label : 'Not sent yet'}</div><div className="v">{money(total(k))}</div><div className="s">{rows.filter((r) => (r.d.fundSpeed || null) === k).length} to fund</div></div>)}
    </div>
    {groups.map(([k, l]) => { const g = rows.filter((r) => (r.d.fundSpeed || null) === k); if (!g.length) return null;
      return (<div key={String(k)} className="card" style={{ marginTop: 14, overflowX: 'auto' }}><h3>{l}</h3>
        <table className="tight"><thead><tr><th>Deal</th><th>What</th><th className="num">Net to send</th><th>Bank</th><th>Sent to funding</th><th>Status</th><th /></tr></thead><tbody>
          {g.map(({ a, d, net, n, b }) => <tr key={d.id}>
            <td><Link href={`/admin/accounts/${a.id}#funding`}>{a.dealId}</Link> {a.name}</td>
            <td className="small">{a.product === 'mca' ? 'Advance' : `Draw ${n}`} · {money(d.amount)} · {fdate(d.date)}</td>
            <td className="num"><b>{money(net)}</b></td>
            <td className="small">{b ? `${b.bank_name || 'Bank'} ••${b.last4 || '??'}` : <span style={{ color: 'var(--bad, #b42318)', fontWeight: 600 }}>No bank account</span>}</td>
            <td className="small">{d.fundAt ? `${when(d.fundAt)} · ${d.fundBy}` : ''}{d.fundNote ? <div>“{d.fundNote}”</div> : null}</td>
            <td className="small">{d.batchId ? 'In an ACH file' : k === 'wire' ? 'To wire' : k ? 'Ready for the NACHA file' : 'Not released'}</td>
            <td className="nw">{canEdit && k === 'wire' && <form action={markDisbursed} className="row" style={{ gap: 4 }}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="draw_id" value={d.id} />
              <input name="ref" required placeholder="Wire ref" style={{ width: 110, padding: '3px 6px' }} /><input type="hidden" name="back" value="funding" /><button className="btn s p">Mark wired</button></form>}
              {canEdit && k && k !== 'wire' && !d.batchId && <Link className="btn s" href="/admin/accounting?tab=ach">Build NACHA file</Link>}</td>
          </tr>)}
        </tbody></table></div>); })}
    {!rows.length && <div className="card empty" style={{ marginTop: 14 }}>Nothing waiting to be funded.</div>}
    <div className="card" style={{ marginTop: 14 }}><h3>Funding schedule</h3>
      <div className="sub small">Regular fundings go out in runs at these times (ET, business days): <b>{runsLabel(s?.funding_runs)}</b>. "Fund now" and "Rush wire" don't wait for a run. Accounting logins are emailed for every funding request, plus the addresses below.</div>
      {canEdit && <form action={saveFundingSettings} className="row" style={{ gap: 8, alignItems: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
        <div><label>Run times (24-hour, comma separated)</label><input name="funding_runs" defaultValue={s?.funding_runs || ''} placeholder="10:00, 12:00, 14:00, 16:00" style={{ width: 260 }} /></div>
        <div style={{ flex: 1, minWidth: 240 }}><label>Also email these addresses</label><input name="funding_emails" defaultValue={s?.funding_emails || ''} placeholder="optional" /></div>
        <button className="btn s">Save</button></form>}
    </div>
  </>);
}

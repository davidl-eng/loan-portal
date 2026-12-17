import Link from 'next/link';
import { money, fdate } from '@/lib/fmt';
import { syndicationRows, brokerLedger, payWeek } from '@/lib/syndication.mjs';
import { ExcelButton } from './client';
import { markCommissionsPaid } from './actions';
import { PartnerAch } from '../syndication/partner-client';
import { nextBizDay } from '@/lib/ach.mjs';

const H = (v) => ({ value: v, fontWeight: 'bold' });
const C = (v) => ({ value: v, ...(typeof v === 'number' ? { format: '$#,##0.00' } : {}) });
const METHOD = { ach: 'ACH', wire: 'Wire', check: 'Check' };

// Every broker commission owed, in one place: upfront (per draw funded) and trailing (on collections), as of a cut-off.
// Weekly: earned through the Friday before the Wednesday pay day. Now: everything earned to date.
export async function Commissions({ sb, list, q, today, canPay }) {
  const now = q.when === 'now';
  const { pay, weekEnding } = payWeek(/^\d{4}-\d{2}-\d{2}$/.test(q.pay || '') ? q.pay : today);
  const cutoff = now ? today : weekEnding;
  const [{ data: synds }, { data: brokers }, { data: parts }, { data: bpays }, { data: banks }] = await Promise.all([sb.from('syndicators').select('*'), sb.from('brokers').select('*').order('name'),
    sb.from('participations').select('*'), sb.from('broker_payments').select('*'), sb.from('partner_bank_accounts').select('broker_id,bank_name,last4').eq('active', true)]);
  const { data: origs } = await sb.from('ach_originators').select('code,company_name').order('code');
  const { draws } = syndicationRows(list, parts || [], synds || [], brokers || [], cutoff);
  const bankOf = Object.fromEntries((banks || []).filter((b) => b.broker_id).map((b) => [b.broker_id, b]));
  const rows = (brokers || []).map((b) => {
    const L = brokerLedger(draws, bpays || [], b.id);
    const up = L.rows.filter((r) => r.due > 0.004 && !r.pendingCb && !r.chargedBack).map((r) => ({ key: `${b.id}|upfront|${r.d.id}|${r.due.toFixed(2)}`, deal: r.a.dealId, dealName: r.a.name, accountId: r.a.id, draw: r.d, amount: r.due }));
    const held = L.rows.filter((r) => r.due > 0.004 && r.pendingCb).length;
    const tr = L.trailingDue > 0.004 ? { key: `${b.id}|trailing||${L.trailingDue.toFixed(2)}`, amount: L.trailingDue } : null;
    const total = Math.round((up.reduce((t, x) => t + x.amount, 0) + (tr?.amount || 0)) * 100) / 100;
    const bk = bankOf[b.id];
    return { b, up, tr, total, held, earned: Math.round((L.rows.reduce((t, r) => t + r.comm, 0) + L.trailingEarned) * 100) / 100,
      paid: Math.round(((bpays || []).filter((p) => p.broker_id === b.id && p.status === 'done').reduce((t, p) => t + Number(p.amount), 0)) * 100) / 100,
      method: METHOD[b.payout_method || 'ach'], bank: bk ? `${bk.bank_name || 'Bank'} ••${bk.last4 || '??'}` : '' };
  }).filter((r) => r.total > 0.004 || r.earned > 0.004).sort((x, y) => y.total - x.total || x.b.name.localeCompare(y.b.name));
  // ACH payees: one credit per item, built into a NACHA file once confirmed
  const achItems = rows.filter((r) => r.method === 'ACH').flatMap((r) => [...r.up.map((x) => ({ field: 'broker', value: x.key, payee: r.b.name, what: `Upfront · ${x.deal} draw ${fdate(x.draw.date)}`, amount: x.amount, ok: !!r.bank, last4: r.bank.split('••')[1], why: 'no bank account' })),
    ...(r.tr ? [{ field: 'broker', value: r.tr.key, payee: r.b.name, what: `Trailing through ${fdate(cutoff)}`, amount: r.tr.amount, ok: !!r.bank, last4: r.bank.split('••')[1], why: 'no bank account' }] : [])]);
  const tot = rows.reduce((t, r) => t + r.total, 0), byM = (m) => rows.filter((r) => r.method === m).reduce((t, r) => t + r.total, 0);
  const xl = [{ sheet: 'Commissions', data: [[H('Broker'), H('Deal'), H('Business'), H('Type'), H('Draw date'), H('Draw amount'), H('Amount due'), H('Payout'), H('Bank on file')],
    ...rows.flatMap((r) => [...r.up.map((x) => [r.b.name, x.deal, x.dealName, 'Upfront', x.draw.date, x.draw.amount, x.amount, r.method, r.bank]),
      ...(r.tr ? [[r.b.name, '', 'All deals', `Trailing through ${cutoff}`, '', '', r.tr.amount, r.method, r.bank]] : [])].map((row) => row.map(C))),
    [H('Total'), C(''), C(''), C(''), C(''), C(''), { value: tot, format: '$#,##0.00', fontWeight: 'bold' }, C(''), C('')]] }];
  const by = (when) => `/admin/accounting?tab=commissions&when=${when}${q.pay ? `&pay=${q.pay}` : ''}`;
  return (<div className="grid" style={{ marginTop: 14 }}>
    <div className="card">
      <div className="tabs"><Link className={!now ? 'on' : ''} href={by('week')}>Weekly (pay Wednesday)</Link><Link className={now ? 'on' : ''} href={by('now')}>Everything due now</Link></div>
      <form className="row" style={{ gap: 8, alignItems: 'end', marginTop: 10, flexWrap: 'wrap' }}><input type="hidden" name="tab" value="commissions" /><input type="hidden" name="when" value={now ? 'now' : 'week'} />
        {!now && <><div><label>Pay day (Wednesday)</label><input type="date" name="pay" defaultValue={pay} /></div><button className="btn">Show</button></>}<span className="sp" />
        <ExcelButton name={`Broker commissions ${now ? today : pay}`} sheets={xl} /></form>
      <p className="sub small" style={{ marginTop: 8 }}>{now ? <>Everything earned through today, <b>{fdate(today)}</b>, and not yet paid: pay it straight away.</> : <>Commissions paid <b>Wednesday {fdate(pay)}</b> for everything earned through <b>Friday {fdate(weekEnding)}</b>, including anything left unpaid from earlier weeks.</>} Upfront commission is earned when a draw funds; trailing commission as payments clear. Anything with a chargeback waiting for approval is held back.</p></div>
    <div className="grid g6">
      <div className="card kpi"><div className="l">Commissions due</div><div className="v">{money(tot)}</div><div className="s">{rows.filter((r) => r.total > 0.004).length} brokers</div></div>
      {['ACH', 'Wire', 'Check'].map((m) => <div key={m} className="card kpi"><div className="l">{m}</div><div className="v">{money(byM(m))}</div></div>)}
    </div>
    {canPay && achItems.length > 0 && <div className="card"><h3>Convert to NACHA (ACH brokers)</h3>
      <p className="sub small">Check the items and the total, then build the file. It's checked against the bank's format before anything is saved; building it records each commission as paid with its trace number. Upload the file to Bank United the same day. Wire and check brokers are paid by hand below.</p>
      <PartnerAch items={achItems} originators={origs || []} defaultOrig={(origs || []).some((o) => o.code === 'TrlnPmt') ? 'TrlnPmt' : origs?.[0]?.code} effective={now ? nextBizDay(today) : pay} /></div>}
    {rows.map((r) => <div key={r.b.id} className="card" style={{ overflowX: 'auto' }}>
      <div className="row"><h3 style={{ margin: 0 }}><Link href={`/admin/syndication/partner?kind=broker&id=${r.b.id}`}>{r.b.name}</Link></h3>
        <span className="sub small" style={{ marginLeft: 10 }}>{r.method}{r.bank ? ` · ${r.bank}` : r.method !== 'Check' ? ' · no bank on file' : ''} · earned {money(r.earned)} · paid {money(r.paid)}{r.held ? ` · ${r.held} held for a chargeback` : ''}</span><span className="sp" /><b>{money(r.total)} due</b></div>
      {r.total > 0.004 ? <form action={markCommissionsPaid} style={{ marginTop: 8 }}><input type="hidden" name="back" value={by(now ? 'now' : 'week')} />
        <table className="tight"><thead><tr><th /><th>Deal</th><th>Commission</th><th className="num">Amount due</th></tr></thead><tbody>
          {r.up.map((x) => <tr key={x.key}><td><input type="checkbox" name="item" value={x.key} defaultChecked disabled={!canPay} /></td><td><Link href={`/admin/accounts/${x.accountId}#syndication`}>{x.deal}</Link> {x.dealName}</td><td>Upfront · draw {fdate(x.draw.date)} ({money(x.draw.amount)})</td><td className="num">{money(x.amount)}</td></tr>)}
          {r.tr && <tr><td><input type="checkbox" name="item" value={r.tr.key} defaultChecked disabled={!canPay} /></td><td>All deals</td><td>Trailing, collections through {fdate(cutoff)}</td><td className="num">{money(r.tr.amount)}</td></tr>}</tbody></table>
        {canPay && <div className="row" style={{ gap: 8, marginTop: 8, alignItems: 'end', flexWrap: 'wrap' }}>
          <div><label>Paid on</label><input type="date" name="pay_date" required defaultValue={now ? today : pay} /></div>
          <div><label>Reference (wire / check no.)</label><input name="ref" style={{ width: 160 }} /></div>
          <button className="btn p">Mark ticked as paid</button>
          {r.method === 'ACH' && <span className="sub small">or include it in the NACHA file above</span>}</div>}
      </form> : <div className="sub small" style={{ marginTop: 6 }}>Nothing due.</div>}
    </div>)}
    {!rows.length && <div className="card empty">No broker commissions yet.</div>}
  </div>);
}

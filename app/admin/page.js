import Link from 'next/link';
import { staffOnly } from './guard';
import { loadAll, loadBrands } from '@/lib/data';
import { money } from '@/lib/fmt';
import { freqOf } from '@/lib/engine.mjs';

// Collections per week: a daily account pays about 5 times a week.
const perWeek = (r) => r.c.weeklyNow * (freqOf(r.a) === 'daily' ? 5 : 1);

export const dynamic = 'force-dynamic';

const Kpi = ({ l, v, s }) => <div className="card kpi"><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>;

export default async function Portfolio({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const [all, brands, { count: pf }, { count: pc }, { data: reqs }] = await Promise.all([loadAll(sb), loadBrands(sb), sb.from('float_fees').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    sb.from('broker_payments').select('id', { count: 'exact', head: true }).eq('kind', 'chargeback').eq('status', 'pending'),
    sb.from('requests').select('id,account_id,kind,method,amount,pay_date,req_date').eq('status', 'pending').order('created_at')]);
  const approvals = ['owner', 'accounting', 'underwriting'].includes(profile.role) ? (pf || 0) + (pc || 0) : 0;
  const bname = Object.fromEntries(brands.map((b) => [b.code, b.name]));
  const used = brands.filter((b) => all.some((r) => r.a.brand === b.code));
  const term = String(q.s || '').trim().toLowerCase(), digits = term.replace(/\D/g, '');
  const hit = (a) => !term || [a.dealId, a.name, a.legalName, a.dba, a.contact, a.email, a.city, a.state].some((v) => String(v || '').toLowerCase().includes(term))
    || (digits.length >= 4 && [a.phone, a.cell].some((v) => String(v || '').replace(/\D/g, '').includes(digits)));
  const rows = (q.brand ? all.filter((r) => r.a.brand === q.brand) : all).filter((r) => hit(r.a));
  const S = (f) => rows.reduce((s, r) => s + f(r), 0);
  const pastDue = rows.filter((r) => r.c.pastDue > 0.004);
  return (<>
    <div className="row"><div><h1>Portfolio</h1><div className="sub">{rows.length} account{rows.length === 1 ? '' : 's'}{q.brand ? ` · ${bname[q.brand] || q.brand}` : ''}{term ? ` matching “${q.s}”` : ''}</div></div>
      <form className="row" style={{ gap: 6, marginLeft: 16 }}>{q.brand && <input type="hidden" name="brand" value={q.brand} />}<input name="s" defaultValue={q.s || ''} placeholder="Search deal ID, business, contact, email, phone" style={{ width: 320 }} /><button className="btn">Search</button>{term && <Link className="btn" href={q.brand ? `/admin?brand=${q.brand}` : '/admin'}>Clear</Link>}</form>
      <span className="sp" /><Link className="btn p" href="/admin/accounts/new">New account</Link></div>
    {(reqs || []).length > 0 && <div className="card" style={{ marginTop: 12, borderColor: '#9db4f0', background: '#e8eefc' }}><b>{reqs.length} customer request{reqs.length === 1 ? '' : 's'} waiting</b>
      <div className="small" style={{ marginTop: 4 }}>{reqs.map((x) => { const r = all.find((y) => y.a.id === x.account_id); return <div key={x.id}><Link href={`/admin/accounts/${x.account_id}`}>{r?.a.dealId} {r?.a.name}</Link>: {x.kind === 'payment' ? { wire: 'wire coming', ach_push: 'ACH coming', ach_debit: 'wants to be debited' }[x.method] : x.kind + ' request'} · {money(x.amount)}{x.pay_date ? ` on ${x.pay_date}` : ''}</div>; })}</div></div>}
    {approvals > 0 && <div className="card" style={{ marginTop: 12, borderColor: '#f5c26b', background: '#fef4e6' }}><b>{approvals} waiting for your approval</b> (float fees / broker chargebacks). <Link href="/admin/syndication?tab=approvals">Review</Link></div>}
    {used.length > 1 && <div className="tabs" style={{ marginTop: 12 }}><Link className={!q.brand ? 'on' : ''} href="/admin">All brands</Link>
      {used.map((b) => <Link key={b.code} className={q.brand === b.code ? 'on' : ''} href={`/admin?brand=${b.code}`}>{b.name}</Link>)}</div>}
    <div className="grid g6" style={{ marginTop: 16 }}>
      <Kpi l="Total credit lines" v={money(S((r) => r.a.limit))} />
      <Kpi l="Outstanding principal" v={money(S((r) => r.c.outstanding))} />
      <Kpi l="Available" v={money(S((r) => r.c.available))} />
      <Kpi l="Total payoff (RTR)" v={money(S((r) => r.c.payoff))} />
      <Kpi l="Collections per week" v={money(S(perWeek))} s="daily accounts × 5" />
      <Kpi l="Past due" v={money(S((r) => r.c.pastDue))} s={`${pastDue.length} account${pastDue.length === 1 ? '' : 's'}`} />
    </div>
    <div className="card" style={{ marginTop: 16, overflowX: 'auto' }}>
      {rows.length === 0 ? <div className="empty">{term ? <>No deals match “{q.s}”.</> : <>No accounts yet. <Link href="/admin/accounts/new">Create the first one</Link>.</>}</div> :
      <table className="tight"><thead><tr>
        <th>Deal ID</th><th>Business</th><th>Brand</th><th>Type</th><th className="num">Line</th><th className="num">Outstanding</th>
        <th className="num">Available</th><th className="num">Payoff (RTR)</th><th className="num">Payment</th><th className="num">Past due</th><th>Status</th>
      </tr></thead><tbody>
        {rows.map(({ a, c }) => <tr key={a.id}>
          <td className="mono"><Link href={`/admin/accounts/${a.id}`}>{a.dealId}</Link></td>
          <td><Link href={`/admin/accounts/${a.id}`}>{a.name}</Link></td>
          <td className="small">{bname[a.brand] || a.brand}{a.funder ? <div className="sub">{a.funder}</div> : null}</td>
          <td>{a.mode === 'mca' ? 'MCA' : 'Loan'}</td>
          <td className="num">{money(a.limit)}</td><td className="num">{money(c.outstanding)}</td><td className="num">{money(c.available)}</td>
          <td className="num">{money(c.payoff)}</td><td className="num">{money(c.weeklyNow)}<span className="sub small">{freqOf(a) === 'daily' ? '/day' : '/wk'}</span></td>
          <td className="num">{c.pastDue > 0.004 ? <span className="tag bad">{money(c.pastDue)}</span> : '—'}</td>
          <td><span className={'tag ' + (a.status === 'active' ? 'ok' : 'warn')}>{a.status}</span></td>
        </tr>)}
      </tbody></table>}
    </div>
  </>);
}

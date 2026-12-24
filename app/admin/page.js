import Link from 'next/link';
import { staffOnly } from './guard';
import { loadAll, loadBrands } from '@/lib/data';
import { money, fdate } from '@/lib/fmt';
import { freqOf, r2 } from '@/lib/engine.mjs';
import { drawBrokers } from '@/lib/syndication.mjs';
import { deleteDeal } from './actions';
import { ConfirmButton } from '@/app/inputs';
import SortSelect from './sort-select';

// Collections per week: a daily account pays about 5 times a week.
const perWeek = (r) => r.c.weeklyNow * (freqOf(r.a) === 'daily' ? 5 : 1);
// A deal's RTR (purchase price x factor, all advances) and upfront broker commission (same rule as the syndication pages).
const rtrOf = (a) => r2(a.draws.reduce((t, d) => t + d.amount * (d.factor || 1), 0));
const commOf = (a, B) => { const first = a.draws[0]?.id; return r2(a.draws.reduce((t, d) => t + drawBrokers(a, d.id, B).reduce((s, b) => s + (b.onLimit ? (d.id === first ? Number(a.limit || 0) * b.up : 0) : d.amount * b.up), 0), 0)); };

export const dynamic = 'force-dynamic';

const Kpi = ({ l, v, s }) => <div className="card kpi"><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>;

export default async function Portfolio({ searchParams }) {
  const q = await searchParams;
  const P = q.p === 'mca' ? 'mca' : 'loc', mca = P === 'mca';
  const { sb, profile } = await staffOnly();
  const [all, brands, { count: pf }, { count: pc }, { data: reqs }] = await Promise.all([loadAll(sb, P), loadBrands(sb), sb.from('float_fees').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    sb.from('broker_payments').select('id', { count: 'exact', head: true }).eq('kind', 'chargeback').eq('status', 'pending'),
    sb.from('requests').select('id,account_id,kind,method,amount,pay_date,req_date').eq('status', 'pending').order('created_at')]);
  const B = mca ? Object.fromEntries(((await sb.from('brokers').select('id,upfront_pct,trailing_pct')).data || []).map((b) => [b.id, b])) : {};
  const approvals = ['owner', 'accounting', 'underwriting'].includes(profile.role) ? (pf || 0) + (pc || 0) : 0;
  const bname = Object.fromEntries(brands.map((b) => [b.code, b.name]));
  const term = String(q.s || '').trim().toLowerCase(), digits = term.replace(/\D/g, '');
  const hit = (a) => !term || [a.dealId, a.name, a.legalName, a.dba, a.contact, a.email, a.city, a.state].some((v) => String(v || '').toLowerCase().includes(term))
    || (digits.length >= 4 && [a.phone, a.cell].some((v) => String(v || '').replace(/\D/g, '').includes(digits)));
  // sort: funded date (first advance), amount (purchase price or line), name or deal ID
  const SORTS = { new: 'Newest funded', old: 'Oldest funded', big: mca ? 'Largest purchase price' : 'Largest line', small: mca ? 'Smallest purchase price' : 'Smallest line', az: 'Business A–Z', za: 'Business Z–A', id: 'Deal ID' };
  const sort = SORTS[q.sort] ? q.sort : 'new';
  const fundedOf = (a) => a.draws[0]?.date || '', amtOf = (r) => (mca ? r.c.drawn : r.a.limit) || 0;
  const cmp = { new: (x, y) => fundedOf(y.a).localeCompare(fundedOf(x.a)), old: (x, y) => (fundedOf(x.a) || '9').localeCompare(fundedOf(y.a) || '9'), big: (x, y) => amtOf(y) - amtOf(x), small: (x, y) => amtOf(x) - amtOf(y),
    az: (x, y) => x.a.name.localeCompare(y.a.name), za: (x, y) => y.a.name.localeCompare(x.a.name), id: (x, y) => String(x.a.dealId).localeCompare(String(y.a.dealId), undefined, { numeric: true }) }[sort];
  const rows = (q.brand ? all.filter((r) => r.a.brand === q.brand) : all).filter((r) => hit(r.a)).sort(cmp);
  const isOwner = profile.role === 'owner';
  // a deal that never moved money can be deleted (the database checks again)
  const deletable = (a) => !a.payments.length && !a.draws.some((d) => d.disbursed || d.batchId) && !(a.changes || []).length;
  const here = `/admin?${new URLSearchParams(Object.fromEntries(Object.entries({ p: mca ? 'mca' : '', brand: q.brand || '', s: q.s || '', sort: q.sort || '' }).filter(([, v]) => v)))}`;
  const S = (f) => rows.reduce((s, r) => s + f(r), 0);
  const pastDue = rows.filter((r) => r.c.pastDue > 0.004);
  return (<>
    <div className="tabs big" style={{ marginBottom: 14 }}><Link className={!mca ? 'on' : ''} href="/admin">Line of credit</Link><Link className={mca ? 'on' : ''} href="/admin?p=mca">MCA</Link></div>
    <div className="row"><div><h1>{mca ? 'MCA portfolio' : 'Portfolio'}</h1><div className="sub">{rows.length} account{rows.length === 1 ? '' : 's'}{q.brand ? ` · ${bname[q.brand] || q.brand}` : ''}{term ? ` matching “${q.s}”` : ''}</div></div>
      <form className="row" style={{ gap: 6, marginLeft: 16 }}>{mca && <input type="hidden" name="p" value="mca" />}{q.brand && <input type="hidden" name="brand" value={q.brand} />}<SortSelect value={sort} options={Object.entries(SORTS)} /><input name="s" defaultValue={q.s || ''} placeholder="Search deal ID, business, contact, email, phone" style={{ width: 320 }} /><button className="btn">Search</button>{term && <Link className="btn" href={`/admin?${new URLSearchParams({ ...(mca ? { p: 'mca' } : {}), ...(q.brand ? { brand: q.brand } : {}) })}`}>Clear</Link>}</form>
      <span className="sp" /><Link className="btn p" href={mca ? '/admin/accounts/new?product=mca' : '/admin/accounts/new'}>{mca ? 'New MCA' : 'New account'}</Link></div>
    {q.err && <div className="err" style={{ marginTop: 10 }}>{q.err}</div>}{q.ok && <div className="note" style={{ marginTop: 10 }}>{q.ok}</div>}
    {(reqs || []).length > 0 && <div className="card" style={{ marginTop: 12, borderColor: '#9db4f0', background: '#e8eefc' }}><b>{reqs.length} customer request{reqs.length === 1 ? '' : 's'} waiting</b>
      <div className="small" style={{ marginTop: 4 }}>{reqs.map((x) => { const r = all.find((y) => y.a.id === x.account_id); return <div key={x.id}><Link href={`/admin/accounts/${x.account_id}`}>{r?.a.dealId} {r?.a.name}</Link>: {x.kind === 'payment' ? { wire: 'wire coming', ach_push: 'ACH coming', ach_debit: 'wants to be debited' }[x.method] : x.kind + ' request'} · {money(x.amount)}{x.pay_date ? ` on ${x.pay_date}` : ''}</div>; })}</div></div>}
    {approvals > 0 && <div className="card" style={{ marginTop: 12, borderColor: '#f5c26b', background: '#fef4e6' }}><b>{approvals} waiting for your approval</b> (float fees / broker chargebacks). <Link href="/admin/syndication?tab=approvals">Review</Link></div>}
    <div className="grid g6" style={{ marginTop: 16 }}>
      {mca ? <><Kpi l="Purchase price" v={money(S((r) => r.c.drawn))} s="total purchases" /><Kpi l="Commission" v={money(S((r) => commOf(r.a, B)))} s="upfront, to brokers" />
        <Kpi l="Total RTR" v={money(S((r) => rtrOf(r.a)))} /><Kpi l="Collected RTR" v={money(S((r) => r.c.prinPaid + r.c.intPaid))} /><Kpi l="Outstanding RTR" v={money(S((r) => r.c.payoff))} /></>
      : <><Kpi l="Total credit lines" v={money(S((r) => r.a.limit))} />
      <Kpi l="Outstanding principal" v={money(S((r) => r.c.outstanding))} />
      <Kpi l="Available" v={money(S((r) => r.c.available))} />
      <Kpi l="Total payoff (RTR)" v={money(S((r) => r.c.payoff))} /></>}
      <Kpi l="Collections per week" v={money(S(perWeek))} s="daily accounts × 5" />
      {!mca && <Kpi l="Past due" v={money(S((r) => r.c.pastDue))} s={`${pastDue.length} account${pastDue.length === 1 ? '' : 's'}`} />}
    </div>
    <div className="card" style={{ marginTop: 16, overflowX: 'auto' }}>
      {rows.length === 0 ? <div className="empty">{term ? <>No deals match “{q.s}”.</> : mca ? <>No MCA deals yet. <Link href="/admin/accounts/new?product=mca">Create the first one</Link>.</> : <>No accounts yet. <Link href="/admin/accounts/new">Create the first one</Link>.</>}</div> :
      <table className="tight"><thead><tr>
        <th>Deal ID</th><th>Business</th><th>Funded</th><th>Brand</th>{mca ? <><th className="num">Purchase price</th><th className="num">Factor</th><th className="num">RTR</th><th className="num">Commission</th><th className="num">Collected RTR</th><th className="num">Outstanding RTR</th></>
        : <><th>Type</th><th className="num">Line</th><th className="num">Outstanding</th><th className="num">Available</th><th className="num">Payoff (RTR)</th></>}<th className="num">Payment</th>{!mca && <th className="num">Past due</th>}<th>Status</th>{isOwner && <th></th>}
      </tr></thead><tbody>
        {rows.map(({ a, c }) => <tr key={a.id}>
          <td className="mono"><Link href={`/admin/accounts/${a.id}`}>{a.dealId}</Link></td>
          <td><Link href={`/admin/accounts/${a.id}`}>{a.name}</Link></td>
          <td className="small nw">{a.draws[0]?.date ? fdate(a.draws[0].date) : <span className="sub">not yet</span>}</td>
          <td className="small">{bname[a.brand] || a.brand}{a.funder ? <div className="sub">{a.funder}</div> : null}</td>
          {mca ? <><td className="num">{money(c.drawn)}</td><td className="num">{a.draws[0]?.factor ? a.draws[0].factor.toFixed(3) : '—'}</td><td className="num">{money(rtrOf(a))}</td>
            <td className="num">{money(commOf(a, B))}</td><td className="num">{money(r2(c.prinPaid + c.intPaid))}</td><td className="num">{money(c.payoff)}</td></>
          : <><td>{a.mode === 'mca' ? 'MCA' : 'Loan'}</td>
          <td className="num">{money(a.limit)}</td><td className="num">{money(c.outstanding)}</td><td className="num">{money(c.available)}</td>
          <td className="num">{money(c.payoff)}</td></>}<td className="num">{money(c.weeklyNow)}<span className="sub small">{freqOf(a) === 'daily' ? '/day' : '/wk'}</span></td>
          {!mca && <td className="num">{c.pastDue > 0.004 ? <span className="tag bad">{money(c.pastDue)}</span> : '—'}</td>}
          <td><span className={'tag ' + (a.status === 'active' ? 'ok' : 'warn')}>{a.status}</span>{/^TEST-/.test(a.dealId || '') && <span className="tag warn" title="Loaded from MCA Suite to check the math; never debited">Test</span>}</td>
          {isOwner && <td>{deletable(a) ? <form action={deleteDeal}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="back" value={here} /><ConfirmButton className="btn s d" message={`Delete ${a.dealId} ${a.name}? Its documents and draft contracts are removed too. This can't be undone.`}>Delete</ConfirmButton></form>
            : <span className="sub small" title="Payments or money sent: its history stays. Close it on the deal page instead.">keep</span>}</td>}
        </tr>)}
      </tbody></table>}
    </div>
  </>);
}

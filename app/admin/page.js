import Link from 'next/link';
import { staffOnly } from './guard';
import { loadAll } from '@/lib/data';
import { money } from '@/lib/fmt';

export const dynamic = 'force-dynamic';

const Kpi = ({ l, v, s }) => <div className="card kpi"><div className="l">{l}</div><div className="v">{v}</div>{s && <div className="s">{s}</div>}</div>;

export default async function Portfolio() {
  const { sb } = await staffOnly();
  const rows = await loadAll(sb);
  const S = (f) => rows.reduce((s, r) => s + f(r), 0);
  const pastDue = rows.filter((r) => r.c.pastDue > 0.004);
  return (<>
    <div className="row"><div><h1>Portfolio</h1><div className="sub">{rows.length} account{rows.length === 1 ? '' : 's'}</div></div>
      <span className="sp" /><Link className="btn p" href="/admin/accounts/new">New account</Link></div>
    <div className="grid g6" style={{ marginTop: 16 }}>
      <Kpi l="Total credit lines" v={money(S((r) => r.a.limit))} />
      <Kpi l="Outstanding principal" v={money(S((r) => r.c.outstanding))} />
      <Kpi l="Available" v={money(S((r) => r.c.available))} />
      <Kpi l="Total payoff (RTR)" v={money(S((r) => r.c.payoff))} />
      <Kpi l="Weekly collections" v={money(S((r) => r.c.weeklyNow))} />
      <Kpi l="Past due" v={money(S((r) => r.c.pastDue))} s={`${pastDue.length} account${pastDue.length === 1 ? '' : 's'}`} />
    </div>
    <div className="card" style={{ marginTop: 16, overflowX: 'auto' }}>
      {rows.length === 0 ? <div className="empty">No accounts yet. <Link href="/admin/accounts/new">Create the first one</Link>.</div> :
      <table className="tight"><thead><tr>
        <th>Deal ID</th><th>Business</th><th>Type</th><th className="num">Line</th><th className="num">Outstanding</th>
        <th className="num">Available</th><th className="num">Payoff (RTR)</th><th className="num">Weekly</th><th className="num">Past due</th><th>Status</th>
      </tr></thead><tbody>
        {rows.map(({ a, c }) => <tr key={a.id}>
          <td className="mono"><Link href={`/admin/accounts/${a.id}`}>{a.dealId}</Link></td>
          <td><Link href={`/admin/accounts/${a.id}`}>{a.name}</Link></td>
          <td>{a.mode === 'mca' ? 'MCA' : 'Loan'}</td>
          <td className="num">{money(a.limit)}</td><td className="num">{money(c.outstanding)}</td><td className="num">{money(c.available)}</td>
          <td className="num">{money(c.payoff)}</td><td className="num">{money(c.weeklyNow)}</td>
          <td className="num">{c.pastDue > 0.004 ? <span className="tag bad">{money(c.pastDue)}</span> : '—'}</td>
          <td><span className={'tag ' + (a.status === 'active' ? 'ok' : 'warn')}>{a.status}</span></td>
        </tr>)}
      </tbody></table>}
    </div>
  </>);
}

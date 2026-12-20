import { isDemoDeal, sampleBank } from '@/lib/plaidsample.mjs';
import Link from 'next/link';
import { staffOnly } from '../guard';
import { loadAll, loadBrands } from '@/lib/data';
import { money, todayNY } from '@/lib/fmt';
import { monitor } from '@/lib/monitor.mjs';
import ProductFilter, { productOf, onlyProduct } from '../product-filter';
import BankAlerts from './alerts';

export const dynamic = 'force-dynamic';

const LEVEL = { look: ['bad', 'Needs a look'], watch: ['warn', 'Watch'], ok: ['ok', 'Healthy'] };
const DOT = { look: 'var(--bad)', watch: 'var(--warn)', ok: 'var(--ok)' };
const Tile = ({ l, v, s, c }) => <div className="card kpi"><div className="l">{l}</div><div className="v" style={c ? { color: c } : undefined}>{v}</div>{s && <div className="s">{s}</div>}</div>;
const off = <span className="sub small">–</span>;

// Every open deal on one page, riskiest first. Today it scores from the portal's own data (bounces, past due, deal changes);
// the bank columns fill in from Plaid once each merchant connects their bank.
export default async function BankMonitor({ searchParams }) {
  const q = await searchParams;
  const { sb, profile } = await staffOnly();
  const P = productOf(q);
  const [all, brands, mr, rv] = await Promise.all([loadAll(sb), loadBrands(sb), sb.from('monitor_rules').select('*').eq('id', 1).maybeSingle(), sb.from('bank_alert_reviews').select('*').order('created_at')]);
  const bname = Object.fromEntries(brands.map((b) => [b.code, b.name]));
  const { rows, counts } = monitor(onlyProduct(all, P), todayNY());
  const sb2 = Object.fromEntries(all.filter(({ a }) => isDemoDeal(a)).map(({ a, c }) => [a.id, sampleBank(a, c, todayNY())]));
  const show = q.f && LEVEL[q.f] ? rows.filter((r) => r.level === q.f) : rows;
  const href = (f) => `/admin/bank-monitor?${new URLSearchParams({ ...(P ? { p: P } : {}), ...(f ? { f } : {}) })}`;
  const aHref = (x) => `/admin/bank-monitor?${new URLSearchParams({ ...(P ? { p: P } : {}), ...x })}`;
  const openDeals = rows.map((r) => ({ id: r.id, dealId: r.dealId, name: r.name }));
  return (<>
    <h1>Bank monitor</h1>
    <p className="sub">Every open deal, riskiest first. Scored today from bounces, past due and deal changes in the portal. Balance and deposit columns fill in from Plaid once a merchant connects their bank.</p>
    <ProductFilter base="/admin/bank-monitor" p={P} keep={q.f ? { f: q.f } : {}} />
    <div className="grid g6" style={{ marginTop: 12 }}>
      <Link href={href('look')} style={{ textDecoration: 'none' }}><Tile l="Needs a look today" v={counts.look} s="2+ bounces, a closed or stopped account, or 7+ days past due" c="var(--bad)" /></Link>
      <Link href={href('watch')} style={{ textDecoration: 'none' }}><Tile l="Watch" v={counts.watch} s="1 bounce, past due, or an active deal change" c="var(--warn)" /></Link>
      <Link href={href('ok')} style={{ textDecoration: 'none' }}><Tile l="Healthy" v={counts.ok} s="No bounces in 30 days, current" c="var(--ok)" /></Link>
      <Tile l="Bank not connected" v={rows.filter((r) => !sb2[r.id]).length} s={`Plaid isn't connected yet${Object.keys(sb2).length ? ` · demo deals show sample data` : ''}`} />
    </div>
    {(q.ok || q.err) && <p className={`small tag ${q.err ? 'bad' : 'ok'}`} style={{ marginTop: 8 }}>{q.err || q.ok}</p>}
    <BankAlerts deals={openDeals} banks={sb2} saved={mr.data?.rules} savedBy={mr.data?.updated_by} reviews={rv.data || []} q={q} href={aHref} canEdit={['owner', 'accounting', 'underwriting'].includes(profile?.role)} />
    <h2 style={{ marginTop: 18 }}>All open deals</h2>
    {q.f && <p className="small" style={{ marginTop: 8 }}>Showing {LEVEL[q.f]?.[1]} only · <Link href={href()}>show all</Link></p>}
    <div className="card" style={{ marginTop: 12, overflowX: 'auto' }}>
      {!show.length ? <p className="sub">No open deals here.</p> :
      <table className="tight"><thead><tr><th></th><th>Deal</th><th>Product</th><th>Bank</th><th className="num">Balance</th><th className="num">Deposits 30d</th><th className="num">Our payment / week</th><th className="num">Share of deposits</th><th className="num">Bounces 30d</th><th className="num">Past due</th><th>What changed</th></tr></thead>
        <tbody>{show.map((r) => <tr key={r.id}>
          <td><span title={LEVEL[r.level][1]} style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: DOT[r.level] }} /></td>
          <td><Link href={`/admin/accounts/${r.id}`}><b>{r.dealId}</b></Link> {r.name}<div className="sub small">{bname[r.brand] || r.brand || ''}</div></td>
          <td>{r.product === 'mca' ? 'MCA' : 'Line of credit'}</td>
          {(() => { const b = sb2[r.id]; return b ? <><td><span className="tag warn" title="Sample data for the demo">Sample</span></td><td className="num" style={b.current < 0 ? { color: 'var(--bad)' } : {}}>{money(b.current)}</td><td className="num">{money(b.deposits30)}</td><td className="num">{money(r.perWeek)}</td><td className="num" style={b.share > 0.2 ? { color: 'var(--bad)', fontWeight: 600 } : {}}>{(b.share * 100).toFixed(1)}%</td></>
            : <><td><span className="tag">Not connected</span></td><td className="num">{off}</td><td className="num">{off}</td><td className="num">{money(r.perWeek)}</td><td className="num">{off}</td></>; })()}
          <td className="num">{r.bounces ? <span className={`tag ${r.bounces >= 2 ? 'bad' : 'warn'}`}>{r.bounces}{r.nsf ? ` · ${r.nsf} NSF` : ''}</span> : '0'}</td>
          <td className="num">{r.pastDue > 0.004 ? <>{money(r.pastDue)}<div className="sub small">{r.dpd} days</div></> : '–'}</td>
          <td className="small">{r.why.length ? r.why.join(' · ') : <span className="sub">Nothing new</span>}{r.changes > 0 && <> · <Link href={`/admin/accounts/${r.id}#instructions`}>changes</Link></>}</td>
        </tr>)}</tbody></table>}
    </div>
  </>);
}

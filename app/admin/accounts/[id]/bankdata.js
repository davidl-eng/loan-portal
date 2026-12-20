import { money, fdate } from '@/lib/fmt';
import { sampleBank } from '@/lib/plaidsample.mjs';

const W = 760, H = 180, PL = 58, PR = 12, PT = 10, PB = 24;
// Daily ending balance, 90 days (one series: no legend). Hover a day for its balance.
function BalanceChart({ series }) {
  const lo = Math.min(0, ...series.map((s) => s.bal)), hi = Math.max(...series.map((s) => s.bal)) * 1.08 || 1;
  const x = (i) => PL + (i / (series.length - 1)) * (W - PL - PR), y = (v) => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
  const ticks = [lo, (lo + hi) / 2, hi].map((v) => Math.round(v / 1000) * 1000);
  const path = series.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.bal).toFixed(1)}`).join('');
  const months = series.map((s, i) => [s, i]).filter(([s, i]) => s.date.endsWith('-01') || i === 0);
  const colW = (W - PL - PR) / series.length;
  return (<svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }} role="img" aria-label="Daily ending balance, last 90 days">
    {ticks.map((t, i) => <g key={i}><line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="var(--line)" /><text x={PL - 6} y={y(t) + 4} fontSize="11" textAnchor="end" fill="var(--mute)">{t < 0 ? '-' : ''}${Math.abs(t / 1000).toFixed(0)}k</text></g>)}
    {lo < 0 && <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="var(--mute)" strokeDasharray="3 3" />}
    {months.map(([s, i]) => <text key={s.date} x={x(i)} y={H - 6} fontSize="11" fill="var(--mute)">{new Date(s.date + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</text>)}
    <path d={path} fill="none" stroke="var(--brand)" strokeWidth="2" strokeLinejoin="round" />
    {series.filter((s) => s.bal < 0).map((s) => { const i = series.indexOf(s); return <circle key={s.date} cx={x(i)} cy={y(s.bal)} r="4" fill="var(--bad)" stroke="#fff" strokeWidth="2" />; })}
    {series.map((s, i) => <rect key={'h' + i} x={x(i) - colW / 2} y={PT} width={colW} height={H - PT - PB} fill="transparent"><title>{`${fdate(s.date)}: ${money(s.bal)}`}</title></rect>)}
  </svg>);
}

// Bank data from Plaid. Demo deals show sample data (clearly marked); real deals show the connect prompt until Plaid is wired.
export default function BankData({ a, c, today, demo, bankLabel }) {
  if (!demo) return <div><p className="sub">Not connected. Once Plaid is set up, the merchant links their bank from their portal (or you send them a link), and this shows their daily balances, deposits, other lenders' debits and returned items, refreshed daily and before each new draw.</p></div>;
  const b = sampleBank(a, c, today, bankLabel);
  const Tile = ({ l, v, s, bad }) => <div className="card kpi"><div className="l">{l}</div><div className="v" style={bad ? { color: 'var(--bad)' } : {}}>{v}</div>{s && <div className="s">{s}</div>}</div>;
  return (<div>
    <p className="small" style={{ margin: '0 0 10px' }}><span className="tag warn">Sample data</span> What Plaid would show for this deal. Made-up figures for the demo, not a real bank feed. {b.bank} · refreshed {fdate(b.refreshed)}</p>
    {b.flags.length > 0 && <div className="card" style={{ background: 'var(--warnbg)', borderColor: '#f5d0a9', marginBottom: 10 }}><b>Worth a look:</b> {b.flags.join(' · ')}</div>}
    <div className="grid g6">
      <Tile l="Current balance" v={money(b.current)} bad={b.current < 0} />
      <Tile l="Avg daily balance" v={money(b.avg30)} s={`30 days · 90 days ${money(b.avg90)}`} />
      <Tile l="Deposits, 30 days" v={money(b.deposits30)} s={`${b.depCount30} deposits`} />
      <Tile l="Our payments vs deposits" v={`${(b.share * 100).toFixed(1)}%`} s={`${money(b.ourWeek)} a week`} bad={b.share > 0.2} />
      <Tile l="Negative days, 30" v={b.negDays30} bad={b.negDays30 > 0} />
      <Tile l="Returned items, 90 days" v={b.nsf90} bad={b.nsf90 > 0} />
    </div>
    <div className="card" style={{ marginTop: 10 }}><h3 style={{ margin: '0 0 6px' }}>Daily ending balance, last 90 days</h3><BalanceChart series={b.series} /><div className="sub small">Red dots: days below zero. Hover the chart for any day's balance.</div></div>
    <div style={{ marginTop: 10 }}>
      <div className="card" style={{ overflowX: 'auto' }}><h3 style={{ margin: '0 0 6px' }}>By month</h3>
        <table className="tight"><thead><tr><th>Month</th><th className="num">Deposits</th><th className="num">#</th><th className="num">Avg balance</th><th className="num">Ending</th><th className="num">Neg days</th><th className="num">Returns</th><th className="num">Our debits</th></tr></thead>
          <tbody>{b.months.map((m) => <tr key={m.month}><td>{new Date(m.month + '-15T12:00:00Z').toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}{m.partial && <span className="sub small"> (part)</span>}</td><td className="num">{money(m.deposits)}</td><td className="num">{m.count}</td><td className="num">{money(m.avgBal)}</td><td className="num">{money(m.endBal)}</td><td className="num">{m.negDays || '–'}</td><td className="num">{m.nsf || '–'}</td><td className="num">{money(m.ours)}</td></tr>)}</tbody></table></div>
      <div className="card" style={{ marginTop: 10 }}><h3 style={{ margin: '0 0 6px' }}>Other lenders' debits found</h3>
        {b.others.length ? <table className="tight"><thead><tr><th>Lender (as on the statement)</th><th className="num">Amount</th><th>How often</th><th>Since</th></tr></thead><tbody>{b.others.map((o) => <tr key={o.name}><td>{o.name}</td><td className="num">{money(o.amount)}</td><td>{o.freq}</td><td>{fdate(o.first)}</td></tr>)}</tbody></table> : <p className="sub">None found in 90 days.</p>}
      </div>
    </div>
    <details className="card" style={{ marginTop: 10 }}><summary><b>Recent transactions</b> <span className="sub small">last 25</span></summary>
      <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Date</th><th>Description</th><th>Category</th><th className="num">Amount</th><th className="num">Balance</th></tr></thead>
        <tbody>{b.recent.map((t, i) => <tr key={i} style={t.ours || t.other ? { fontWeight: 600 } : {}}><td>{fdate(t.date)}</td><td>{t.name}</td><td>{t.ret ? <span className="tag bad">{t.cat} {t.ret}</span> : t.other ? <span className="tag warn">{t.cat}</span> : t.cat}</td><td className="num" style={{ color: t.amount < 0 ? 'var(--ink)' : 'var(--ok)' }}>{money(t.amount)}</td><td className="num">{money(t.bal)}</td></tr>)}</tbody></table></details>
  </div>);
}

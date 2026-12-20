'use client';
import { useMemo, useState } from 'react';

const money = (x) => (x < 0 ? '-' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const FILTERS = [['all', 'All'], ['in', 'Deposits'], ['out', 'Withdrawals'], ['ours', 'Our debits'], ['other', 'Other lenders'], ['ret', 'Returns']];

// The account's transactions the way the bank shows them: newest first, grouped by day, with the running balance.
export default function BankTransactions({ tx, bank }) {
  const [f, setF] = useState('all'), [q, setQ] = useState(''), [n, setN] = useState(60);
  const list = useMemo(() => tx.filter((t) => (f === 'all' || (f === 'in' && t.amount > 0) || (f === 'out' && t.amount < 0) || (f === 'ours' && t.ours) || (f === 'other' && t.other) || (f === 'ret' && t.ret))
    && (!q || t.name.toLowerCase().includes(q.toLowerCase()) || String(Math.abs(t.amount)).includes(q.replace(/[$,]/g, '')))), [tx, f, q]);
  const shown = list.slice(0, n);
  const tin = list.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0), tout = list.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  let last = '';
  return (<details className="card fold" style={{ marginTop: 10 }}><summary><b>Transactions</b><span className="sub small"> · {bank} · last 90 days · {tx.length} transactions</span></summary>
    <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
      <span className="sp" />
      <input placeholder="Search description or amount" value={q} onChange={(e) => { setQ(e.target.value); setN(60); }} style={{ width: 220 }} />
    </div>
    <div className="tabs" style={{ marginTop: 8 }}>{FILTERS.map(([k, l]) => <a key={k} href="#" className={f === k ? 'on' : ''} onClick={(e) => { e.preventDefault(); setF(k); setN(60); }}>{l}</a>)}</div>
    <p className="sub small" style={{ margin: '6px 0' }}>{list.length} shown · in {money(tin)} · out {money(tout)}</p>
    <div style={{ overflowX: 'auto' }}><table className="tight"><thead><tr><th>Description</th><th>Category</th><th className="num">Amount</th><th className="num">Balance</th></tr></thead>
      <tbody>{shown.map((t) => { const head = t.date !== last; last = t.date; return [
        head && <tr key={'d' + t.id}><td colSpan={4} style={{ background: '#f6f7f9', fontWeight: 600, fontSize: 12, color: 'var(--mute)' }}>{day(t.date)}</td></tr>,
        <tr key={t.id} style={t.ours || t.other || t.ret ? { fontWeight: 600 } : {}}>
          <td>{t.name}{t.pending && <span className="tag" style={{ marginLeft: 6 }}>Pending</span>}</td>
          <td>{t.ret ? <span className="tag bad">Returned {t.ret}</span> : t.other ? <span className="tag warn">Other lender</span> : t.ours ? <span className="tag">Our debit</span> : <span className="sub small">{t.cat}</span>}</td>
          <td className="num" style={{ color: t.amount > 0 ? 'var(--ok)' : 'var(--ink)' }}>{t.amount > 0 ? '+' : ''}{money(t.amount)}</td>
          <td className="num" style={t.bal < 0 ? { color: 'var(--bad)' } : {}}>{money(t.bal)}</td></tr>]; })}</tbody></table></div>
    {!list.length && <p className="sub">No transactions match.</p>}
    {list.length > n && <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => setN(n + 100)}>Show more ({list.length - n} left)</button>}
  </details>);
}

'use client';
import { useActionState, useEffect, useState } from 'react';
import { buildPartnerAch, revealPartnerNumber } from './partner-actions';

function save(text, name) { const u = URL.createObjectURL(new Blob([text], { type: 'text/plain' })); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); }

export function RevealPartner({ bankId, last4 }) {
  const [n, setN] = useState(null), [err, setErr] = useState('');
  return n ? <span className="mono">{n}</span> : <span className="mono">••{last4} <button type="button" className="btn s" onClick={async () => { const r = await revealPartnerNumber(bankId); r.error ? setErr(r.error) : setN(r.number); }}>Show full number</button>{err && <span className="small"> {err}</span>}</span>;
}

// Tick payouts and commissions, pick the batch and date, build the credit file and download it.
export function PartnerAch({ items, originators, defaultOrig, effective }) {
  const [st, act, busy] = useActionState(buildPartnerAch, null);
  const [on, setOn] = useState(() => Object.fromEntries(items.filter((i) => i.ok).map((i) => [i.value, true])));
  useEffect(() => { if (st?.file) save(st.file, st.name); }, [st]);
  const total = items.filter((i) => on[i.value]).reduce((s, i) => s + i.amount, 0);
  return (<form action={act}>
    <table className="tight"><thead><tr><th /><th>Payee</th><th>For</th><th>Bank</th><th className="num">Amount</th></tr></thead><tbody>
      {items.map((i) => <tr key={i.value}><td><input type="checkbox" name={i.field} value={i.value} disabled={!i.ok} checked={!!on[i.value]} onChange={(e) => setOn({ ...on, [i.value]: e.target.checked })} /></td>
        <td>{i.payee}</td><td className="small">{i.what}</td><td>{i.ok ? <span className="small mono">••{i.last4}</span> : <span className="tag bad">{i.why}</span>}</td><td className="num">${i.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td></tr>)}
      {!items.length && <tr><td colSpan={5} className="empty">Nothing to pay. Save this week's payouts first, or there are no commissions due.</td></tr>}</tbody></table>
    {items.length > 0 && <div className="row" style={{ gap: 8, alignItems: 'end', marginTop: 10 }}>
      <div><label>Send under batch</label><select name="originator" defaultValue={defaultOrig} style={{ width: 'auto' }}>{originators.map((o) => <option key={o.code} value={o.code}>{o.code} · {o.company_name}</option>)}</select></div>
      <div><label>Effective date</label><input type="date" name="effective" defaultValue={effective} /></div>
      <button className="btn p" disabled={busy || !total}>{busy ? 'Building…' : `Build ACH credit file ($${total.toLocaleString('en-US', { minimumFractionDigits: 2 })})`}</button></div>}
    {st?.error && <div className="msg err" style={{ marginTop: 10 }}>{st.error}</div>}
    {st?.ok && <div className="msg ok" style={{ marginTop: 10 }}>{st.ok} The file downloaded; upload it to the bank. Batches: {st.totals.batches.map((b) => `${b.desc} ${b.count} · $${b.total.toFixed(2)}`).join(' | ')}</div>}
  </form>);
}

import { money } from '@/lib/fmt';

// Which draws a payment applies to, and (for a paydown) how it's split and what it does. Worded for a line of credit or an MCA.
// Ticking draws applies the payment only to those (pro rata across them for a paydown); paid-off draws are shown but can't be picked.
export default function PaydownFields({ a, c, target, effect }) {
  const mca = a.product === 'mca', w = mca ? 'advance' : 'draw', W = mca ? 'Advance' : 'Draw';
  const ids = target && !['oldest', 'newest', 'prorata'].includes(target) ? target.split(',') : [];
  const bal = (d) => c?.perDraw?.[d.id]?.remaining ?? null, paid = (d) => bal(d) != null && bal(d) <= 0.004;
  const desc = (d, i) => `${W} #${i + 1} · ${money(d.amount)}${mca && d.factor ? ` × ${Number(d.factor).toFixed(2)}` : ''} · ${d.date}${bal(d) == null ? '' : paid(d) ? ' · paid in full, $0 balance' : ` · ${money(bal(d))} owed`}`;
  return (<>
    <div style={{ gridColumn: '1 / -1' }}><label>Apply only to these {w}s <span className="sub small">(optional; none ticked = the usual order below)</span></label>
      {a.draws.map((d, i) => <label key={d.id} className="small" style={{ display: 'block', fontWeight: 400, color: paid(d) ? 'var(--mute)' : undefined }}>
        <input type="checkbox" name="draws" value={d.id} defaultChecked={ids.includes(d.id)} disabled={paid(d) && !ids.includes(d.id)} style={{ width: 'auto', marginRight: 6 }} />{desc(d, i)}</label>)}
      <div className="sub small">A scheduled {mca ? 'remittance' : 'payment'} pays the ticked {w}s' installments first. A paydown is split across the ticked {w}s by what each owes.</div></div>
    <div><label>Paydown applies to (if none ticked)</label><select name="target" defaultValue={ids.length ? a.pdTarget : (target || a.pdTarget)}>
      <option value="oldest">Oldest {w}s first</option><option value="newest">Newest {w}s first</option><option value="prorata">Pro rata across {w}s</option>
      {a.draws.map((d, i) => <option key={d.id} value={d.id} disabled={paid(d) && target !== d.id}>{desc(d, i)}</option>)}</select>
      {mca && <div className="sub small">Each advance is listed (renewals add more). The paydown reduces that advance's RTR dollar for dollar.</div>}</div>
    <div><label>Paydown effect</label><select name="effect" defaultValue={effect || a.pdEffect}>
      <option value="reamortize">Lower the {mca ? 'remittance' : 'payment'}, same end date</option><option value="shorten">Keep the {mca ? 'remittance' : 'payment'}, finish sooner</option></select></div>
  </>);
}

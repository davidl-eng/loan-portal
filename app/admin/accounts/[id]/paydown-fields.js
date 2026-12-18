import { money } from '@/lib/fmt';

// "Which draw / advance does this paydown go to" and "what it does", worded for a line of credit or an MCA.
export default function PaydownFields({ a, target, effect }) {
  const mca = a.product === 'mca', w = mca ? 'advance' : 'draw', W = mca ? 'Advance' : 'Draw';
  return (<>
    <div><label>Paydown applies to</label><select name="target" defaultValue={target || a.pdTarget}>
      <option value="oldest">Oldest {w}s first</option><option value="newest">Newest {w}s first</option><option value="prorata">Pro rata across {w}s</option>
      {a.draws.map((d, i) => <option key={d.id} value={d.id}>{W} #{i + 1} only · {money(d.amount)}{mca && d.factor ? ` × ${Number(d.factor).toFixed(2)}` : ''} · {d.date}</option>)}</select>
      {mca && <div className="sub small">Each advance is listed (renewals add more). The paydown reduces that advance's RTR dollar for dollar.</div>}</div>
    <div><label>Paydown effect</label><select name="effect" defaultValue={effect || a.pdEffect}>
      <option value="reamortize">Lower the {mca ? 'remittance' : 'payment'}, same end date</option><option value="shorten">Keep the {mca ? 'remittance' : 'payment'}, finish sooner</option></select></div>
  </>);
}

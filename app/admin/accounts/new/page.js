import Link from 'next/link';
import { createAccount } from '../../actions';
import { DAYS } from '@/lib/engine.mjs';

export default async function NewAccount({ searchParams }) {
  const q = await searchParams;
  return (<>
    <Link className="back" href="/admin">← Portfolio</Link>
    <h1>New account</h1>
    <div className="sub">A Deal ID (LOC-…) is assigned automatically.</div>
    {q.err && <div className="err">{q.err}</div>}
    <form action={createAccount} className="card" style={{ marginTop: 16, maxWidth: 720 }}>
      <label>Business name</label><input name="name" required />
      <div className="f2">
        <div><label>Contact</label><input name="contact" /></div>
        <div><label>Email</label><input name="email" type="email" /></div>
        <div><label>Documents</label><select name="mode"><option value="loan">Loan (Master Business Line of Credit)</option><option value="mca">MCA (Master Purchase Agreement)</option></select></div>
        <div><label>Credit line</label><input name="limit" inputMode="decimal" required /></div>
        <div><label>Payment day</label><select name="pay_day" defaultValue="1">{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></div>
        <div><label>Default annual rate %</label><input name="rate" inputMode="decimal" defaultValue="89.52" required /></div>
        <div><label>Default term (weeks)</label><input name="term" inputMode="numeric" defaultValue="36" required /></div>
        <div><label>Draw fee %</label><input name="fee" inputMode="decimal" defaultValue="6" required /></div>
        <div><label>Origination fee % (first draw)</label><input name="orig" inputMode="decimal" defaultValue="0" /></div>
        <div><label>Returned payment fee</label><input name="nsf" inputMode="decimal" defaultValue="35" /></div>
        <div><label>Line expires</label><input name="expires" type="date" /></div>
      </div>
      <button className="btn p" style={{ marginTop: 16 }}>Create account</button>
    </form>
  </>);
}

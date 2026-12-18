import { Money, Pct } from '@/app/inputs';
import { DAYS } from '@/lib/engine.mjs';

// The New MCA form: business, brand, and the advance terms (purchase price, factor, remittance, funded date).
export default function McaForm({ brands, action }) {
  return (<form action={action}>
    <div className="card"><h2>Business</h2><div className="grid g2">
      <label>Business name<input name="name" required /></label><label>Legal name<input name="legal_name" /></label>
      <label>DBA<input name="dba" /></label><label>Contact name<input name="contact" /></label>
      <label>Email<input name="email" type="email" /></label><label>Business phone<input name="phone" /></label>
      <label>Cell<input name="cell" /></label><label>Underwriter email (gets this deal&apos;s bounces)<input name="underwriter_email" type="email" /></label>
      <label>Brand<select name="brand" defaultValue="trueline">{brands.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}</select></label>
      <label>Funder (if different)<input name="funder" /></label>
    </div></div>
    <div className="card" style={{ marginTop: 14 }}><h2>Advance</h2><div className="grid g2">
      <label>Purchase price (funded amount)<Money name="amount" required /></label>
      <label>Factor rate<input name="factor" inputMode="decimal" placeholder="1.35" required /></label>
      <label>Remittance per payment<Money name="pay_amount" required /></label>
      <label>Remittance schedule<select name="pay_freq" defaultValue="daily"><option value="daily">Daily (business days)</option><option value="weekly">Weekly</option></select></label>
      <label>Weekly payment day (weekly only)<select name="pay_day" defaultValue="1">{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
      <label>Funded date<input name="funded" type="date" required /></label>
      <label>Fee withheld at funding (% of purchase price)<Pct name="fee" defaultValue="0" /></label>
      <label>Returned payment fee<Money name="nsf" defaultValue="35" /></label>
    </div>
    <div className="sub small" style={{ marginTop: 8 }}>The purchased amount (RTR) is the purchase price × factor. Remittances start the business day after funding (weekly: the next payment day) and run until the RTR is collected; the last one is whatever is left. Each remittance is split between purchase price and discount in the same ratio throughout.</div></div>
    <div className="row" style={{ marginTop: 14 }}><button className="btn p">Create MCA</button></div>
  </form>);
}

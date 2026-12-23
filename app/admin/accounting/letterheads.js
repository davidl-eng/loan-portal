import { saveLetterhead } from './actions';

// Each brand's letterhead and the wire instructions printed on its early payoff and payoff letters.
// Account numbers show as the last 4 digits; type a new one only to change it.
export default async function Letterheads({ sb, brands, role }) {
  const { data: wires } = await sb.from('brand_payoff_wire').select('*');
  const w = Object.fromEntries((wires || []).map((x) => [x.brand, x]));
  return (<div className="card" style={{ marginTop: 16 }}><h2>Letterheads &amp; payoff wire instructions</h2>
    <div className="sub small">Printed on each brand's letters. The wire block goes on early payoff addendums and payoff letters. {role !== 'owner' && 'Only an owner can change the letterhead lines; accounting can change the wire details.'}</div>
    {brands.map((b) => { const x = w[b.code] || {}; return <details key={b.code} className="fold" style={{ marginTop: 8 }}>
      <summary><b>{b.name}</b> <span className="sub small">{x.account_number ? `${x.bank_name || 'Bank'} ••${String(x.account_number).slice(-4)}` : 'no wire instructions'}{b.letter_address ? '' : ' · no letterhead address'}</span></summary>
      <form action={saveLetterhead} className="f2" style={{ marginTop: 8 }}><input type="hidden" name="brand" value={b.code} />
        <div style={{ gridColumn: '1 / -1' }}><label>Letterhead address</label><input name="letter_address" defaultValue={b.letter_address || ''} disabled={role !== 'owner'} /></div>
        <div><label>Letterhead email</label><input name="support_email" defaultValue={b.support_email || ''} disabled={role !== 'owner'} /></div>
        <div><label>Letterhead phone</label><input name="support_phone" defaultValue={b.support_phone || ''} disabled={role !== 'owner'} /></div>
        <div><label>Bank</label><input name="bank_name" defaultValue={x.bank_name || ''} placeholder="Chase Bank" /></div>
        <div><label>Account name (c/o)</label><input name="account_name" defaultValue={x.account_name || ''} /></div>
        <div style={{ gridColumn: '1 / -1' }}><label>Address line (printed under the account name)</label><input name="holder_address" defaultValue={x.holder_address || ''} /></div>
        <div><label>Account number {x.account_number ? `(now ••${String(x.account_number).slice(-4)}; leave blank to keep)` : ''}</label><input name="account_number" inputMode="numeric" autoComplete="off" /></div>
        <div><label>Wire routing number</label><input name="routing" inputMode="numeric" defaultValue={x.routing || ''} maxLength={9} /></div>
        <div><button className="btn p">Save {b.name}</button>{x.updated_at && <span className="sub small"> Wire details last changed {new Date(x.updated_at).toLocaleDateString('en-US')} by {x.updated_by}</span>}</div>
      </form></details>; })}
  </div>);
}

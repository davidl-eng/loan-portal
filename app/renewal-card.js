import { money, fdate } from '@/lib/fmt';

// The client's view of a more-funding offer: eligible (no terms) or a renewal with terms, and their answer.
export default function RenewalCard({ o, a, action, preview }) {
  const per = a.payFreq === 'daily' ? 'business day' : 'week';
  const answered = o.status === 'interested' ? 'You told us you’re interested. We’ll be in touch shortly.' : o.status === 'declined' ? 'You said not right now. You can still change your mind until it expires.' : null;
  return (<div className="card" style={{ marginTop: 16, borderColor: '#9fd3a8', background: '#f2fbf4' }}>
    <h2>{o.kind === 'available' ? 'You’re eligible for more funding' : 'Your renewal offer'}</h2>
    {o.kind === 'terms' && <table className="tight" style={{ maxWidth: 460 }}><tbody>
      <tr><td>New funding</td><td className="num"><b>{money(o.amount)}</b></td></tr>
      {Number(o.payoff) > 0 && <tr><td>Pays off your current balance</td><td className="num">{money(o.payoff)}</td></tr>}
      {Number(o.fee) > 0 && <tr><td>Fee</td><td className="num">{money(o.fee)}</td></tr>}
      <tr><td>You receive</td><td className="num"><b>{money(o.net)}</b></td></tr>
      <tr><td>Payments</td><td className="num">{o.payments} × {money(o.pay_amount)} each {per}</td></tr>
    </tbody></table>}
    {o.note && <p style={{ marginTop: 8 }}>{o.note}</p>}
    {o.contract_id && o.kind === 'terms' && <div className="small" style={{ marginTop: 6 }}>If you go ahead, your renewal contract is ready to sign at the top of this page.</div>}
    {o.expires && <div className="sub small" style={{ marginTop: 6 }}>Open until {fdate(o.expires)}.</div>}
    {answered && <div className="note" style={{ marginTop: 8 }}>{answered}</div>}
    {action && o.status !== 'interested' && <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
      <form action={action}><input type="hidden" name="offer_id" value={o.id} /><input type="hidden" name="answer" value="interested" /><button className="btn p">I’m interested</button></form>
      {o.status === 'sent' && <form action={action}><input type="hidden" name="offer_id" value={o.id} /><input type="hidden" name="answer" value="declined" /><button className="btn s">Not right now</button></form>}
    </div>}
    {!action && preview && <div className="sub small" style={{ marginTop: 8 }}>(Preview: the client answers here.)</div>}
  </div>);
}

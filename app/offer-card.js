'use client';
import { useState } from 'react';
import { T } from '@/lib/engine.mjs';
import { money, fdate } from '@/lib/fmt';

// The client's view of a paydown offer we agreed with them, and their confirmation.
// Gets plain numbers only: a client component can't be handed the engine's results (they hold functions).
export default function OfferCard({ o, mode, drawIds, owed: owedBy, owedAll, action, oneTime }) {
  const a = { mode };
  const [how, setHow] = useState('ach_debit');
  const i = drawIds.indexOf(o.target), where = oneTime ? 'your advance' : i >= 0 ? `Draw #${i + 1}` : 'all your draws, pro rata';
  const cash = Number(o.cash_amount), disc = Number(o.discount), word = T(a, 'payment').toLowerCase();
  const owed = i >= 0 ? owedBy[o.target] : owedAll;
  const payoff = owed != null && cash + disc >= owed - 0.01;
  return (<div className="card" style={{ marginTop: 16, borderColor: '#9db4f0', background: '#f3f6fd' }}>
    <h2>{oneTime ? (o.status === 'accepted' ? 'Your confirmed early payoff' : 'Your early payoff offer') : o.status === 'accepted' ? 'Your confirmed paydown' : 'Your paydown offer'}</h2>
    <p style={{ margin: '6px 0' }}>You pay <b>{money(cash)}</b>{o.pay_by ? <> by <b>{fdate(o.pay_by)}</b></> : ''}, applied to <b>{where}</b>.
      {disc > 0 && <> You receive a <b>{money(disc)}</b> discount, so <b>{money(cash + disc)}</b> comes off what you owe.</>}
      {' '}{payoff ? `That pays ${oneTime ? 'your advance' : i >= 0 ? 'this draw' : 'your balance'} off in full.` : o.effect === 'shorten' ? `Your ${word} stays the same and you finish sooner.` : `Your ${word}s go down and the end date stays the same.`}</p>
    {o.note && <div className="sub small">{o.note}</div>}
    {o.status === 'accepted' ? <div className="note small" style={{ marginTop: 8 }}>You confirmed this on {fdate(String(o.accepted_at).slice(0, 10))}{o.accept_method === 'ach_debit' ? ' and asked us to debit your account' : o.accept_method === 'wire' ? ' and will send a wire' : ' and will send an ACH payment'}. The discount is applied once your payment arrives.</div>
      : <form action={action} style={{ marginTop: 8 }}><input type="hidden" name="offer_id" value={o.id} />
        <div className="small"><b>Yes, I choose this {oneTime ? 'early payoff' : 'paydown'}. I'll pay by:</b></div>
        {[['ach_debit', 'Debit my bank account by ACH'], ['ach_push', "I'll send an ACH payment"], ['wire', "I'll send a wire"]].map(([v, l]) =>
          <label key={v} className="small" style={{ display: 'block', fontWeight: 400 }}><input type="radio" name="method" value={v} checked={how === v} onChange={() => setHow(v)} style={{ width: 'auto', marginRight: 6 }} />{l}</label>)}
        {how === 'ach_debit' && <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 6 }}><input type="checkbox" name="authorize" value="yes" required style={{ width: 'auto', marginRight: 6 }} />
          I authorize Trueline Capital to debit the bank account on file for {money(cash)}{o.pay_by ? ` on or before ${fdate(o.pay_by)}` : ''}.</label>}
        <button className="btn p" style={{ marginTop: 8 }} disabled={!action}>Confirm this {oneTime ? 'early payoff' : 'paydown'}</button></form>}
  </div>);
}

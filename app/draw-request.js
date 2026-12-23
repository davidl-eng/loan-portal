'use client';
import { useState } from 'react';
import { drawConfirmation } from '@/lib/drawconfirm.mjs';
import DrawConfirmDoc from '@/app/draw-confirm-doc';
import { Money } from '@/app/inputs';

const fmt = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Request a draw: amount, then the draw confirmation filled in live, then the customer's typed name and "I confirm".
export default function DrawRequest({ a, c, today, action, disabled, pending = [], label, confBase = '/portal/confirmations/' }) {
  const [amt, setAmt] = useState(0), [name, setName] = useState(''), [title, setTitle] = useState(''), [ok, setOk] = useState(false);
  const over = amt > c.available + 0.004, M = a.mode === 'mca';
  const W = M ? { doc: 'Draw confirmation', pay: 'remittance', got: 'have', got2: ' funded to your account', agree: 'draw confirmation and agree to the sale it describes. I understand my request is my agreement and has the same effect as my signature.' }
    : { doc: 'Loan confirmation', pay: 'payment', got: 'receive', got2: '', agree: 'advance request and loan confirmation and agree to its terms, including the finance charge and payment schedule. I accept it electronically as Borrower.' };
  const d = amt > 0 && !over ? drawConfirmation(a, c, { amount: amt, today, name, title }) : null;
  return (<form action={action} className="card" style={{ marginTop: 16 }}>
    <h2>{label}</h2>
    <div className="sub small">Up to {fmt(c.available)} available. Each draw needs our approval.</div>
    <div><label>Amount</label><Money name="amount" required onValue={setAmt} /></div>
    {over && <div className="err" style={{ marginTop: 8 }}>That's more than the {fmt(c.available)} available.</div>}
    {d && <>
      <div className="note" style={{ marginTop: 12 }}>
        You'd {W.got} <b>{fmt(d.terms.net)}</b>{W.got2} after the {fmt(d.terms.fee + d.terms.orig)} fee. This draw adds <b>{fmt(d.terms.pay)}</b> to your {d.terms.freq} {W.pay}, for a new total of <b>{fmt(d.total)}</b>.
      </div>
      <details className="fold" open style={{ marginTop: 12, border: '1px solid var(--line)', borderRadius: 8, padding: '8px 12px', maxHeight: 460, overflow: 'auto' }}>
        <summary><b>{W.doc}</b> <span className="sub small">Read before you confirm</span></summary>
        <div style={{ marginTop: 10 }}><DrawConfirmDoc d={d} /></div>
      </details>
      <div className="f2" style={{ marginTop: 10 }}>
        <div><label>Your full name (authorized representative)</label><input name="signer_name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div><label>Title</label><input name="signer_title" maxLength={80} placeholder="Owner, Managing Member…" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      </div>
      <label className="row" style={{ gap: 8, marginTop: 10, alignItems: 'flex-start', fontWeight: 400 }}>
        <input type="checkbox" name="confirm" value="yes" required checked={ok} onChange={(e) => setOk(e.target.checked)} style={{ width: 'auto', marginTop: 3 }} />
        <span>I am authorized to act for {(a.legalName || a.name)}. I have read this {W.agree}</span>
      </label>
    </>}
    <label>Note (optional)</label><input name="note" maxLength={500} />
    <div><button className="btn p" style={{ marginTop: 12 }} disabled={disabled || !d || !ok || name.trim().length < 3}>Confirm and send request</button>{disabled && <div className="sub small" style={{ marginTop: 4 }}>This is the staff preview, so nothing can be sent from here. Sign in with the merchant's own login to send a request.</div>}</div>
    {pending.length > 0 && <div className="sub small" style={{ marginTop: 10 }}>Waiting for approval: {pending.map((x, i) => <span key={x.id}>{i ? ', ' : ''}{fmt(x.amount)}{x.confirmation ? <> (<a href={`${confBase}${x.id}`}>confirmation</a>)</> : ''}</span>)}</div>}
  </form>);
}

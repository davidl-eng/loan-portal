'use client';
import { useState } from 'react';
import DrawConfirmDoc from '@/app/draw-confirm-doc';

const fmt = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// New money sent by underwriting: the filled-in confirmation, and the merchant's typed name and "I agree".
export default function ConfirmOffer({ id, doc, note, merchant, action, disabled }) {
  const [name, setName] = useState(''), [title, setTitle] = useState(''), [ok, setOk] = useState(false);
  const M = doc.kind === 'mca';
  return (<form action={action} className="card" style={{ marginTop: 16, borderColor: 'var(--accent, #1d4ed8)' }}>
    <input type="hidden" name="request_id" value={id} />
    <h2>New {M ? 'draw' : 'loan'} ready for you to confirm: {fmt(doc.amount)}</h2>
    <div className="note" style={{ marginTop: 8 }}>
      You'd {M ? 'have' : 'receive'} <b>{fmt(doc.terms.net)}</b>{M ? ' funded to your account' : ''} after the {fmt(doc.terms.fee + doc.terms.orig)} fee. This adds <b>{fmt(doc.terms.pay)}</b> to your {doc.terms.freq} {M ? 'remittance' : 'payment'}, for a new total of <b>{fmt(doc.total)}</b>.
      {note && <div style={{ marginTop: 6 }}>Note from Trueline Capital: {note}</div>}
    </div>
    <details className="fold" open style={{ marginTop: 12, border: '1px solid var(--line)', borderRadius: 8, padding: '8px 12px', maxHeight: 460, overflow: 'auto' }}>
      <summary><b>{M ? 'Draw confirmation' : 'Loan confirmation'}</b> <span className="sub small">Read before you confirm</span></summary>
      <div style={{ marginTop: 10 }}><DrawConfirmDoc d={doc} /></div>
    </details>
    <div className="f2" style={{ marginTop: 10 }}>
      <div><label>Your full name (authorized representative)</label><input name="signer_name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div><label>Title</label><input name="signer_title" maxLength={80} placeholder="Owner, Managing Member…" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
    </div>
    <label className="row" style={{ gap: 8, marginTop: 10, alignItems: 'flex-start', fontWeight: 400 }}>
      <input type="checkbox" name="confirm" value="yes" required checked={ok} onChange={(e) => setOk(e.target.checked)} style={{ width: 'auto', marginTop: 3 }} />
      <span>I am authorized to act for {merchant}. I have read this {M ? 'draw confirmation and agree to the sale it describes. I understand my confirmation is my agreement and has the same effect as my signature.' : 'advance request and loan confirmation and agree to its terms, including the finance charge and payment schedule. I accept it electronically as Borrower.'}</span>
    </label>
    <button className="btn p" style={{ marginTop: 12 }} disabled={disabled || !ok || name.trim().length < 3}>Confirm</button>
  </form>);
}

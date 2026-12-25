// Client portal: agreements sent to sign, signed copies to download. Signing happens here: typed name + consent.
import PdfPages from './pdf-pages';
const when = (t) => (t ? new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET' : '');

export default function SignCard({ contracts, me, action }) {
  if (!contracts?.length) return null;
  const mine = (c) => { const done = new Set((c.signatures || []).map((s) => s.slot));
    const open = (c.signers || []).map((s, i) => ({ ...s, slot: i })).filter((s) => !done.has(s.slot));
    return open.find((s) => s.email && s.email.toLowerCase() === me) || open.find((s) => !s.email) || null; };
  const waiting = contracts.filter((c) => c.status !== 'signed'), signed = contracts.filter((c) => c.status === 'signed');
  return (<div className="card" id="sign" style={{ marginTop: 12 }}><h2>{waiting.length ? 'Documents to sign' : 'Your signed documents'}</h2>
    {waiting.length > 0 && <div className="small" style={{ marginBottom: 4 }}>Read the agreement below and sign it right here in the portal. No printing, scanning or DocuSign needed.</div>}
    {waiting.map((c) => { const slot = mine(c);
      return (<div key={c.id} style={{ borderTop: '1px solid var(--line, #e3e7ee)', paddingTop: 10, marginTop: 10 }}>
        <b>{c.title}</b><div className="sub small">Sent {when(c.sent_at)}{c.status === 'partly_signed' ? ` · signed by ${(c.signatures || []).map((s) => s.name).join(', ')}` : ''}</div>
        <div style={{ marginTop: 6 }}><a className="small" href={c.url} download>Download a copy (PDF)</a></div>
        {c.url && <PdfPages url={c.url} height={520} />}
        {c.docusign_envelope_id ? <div className="note small" style={{ marginTop: 10 }}>This one is signed through DocuSign: open the DocuSign email sent to {(c.signers || []).map((s) => s.name).join(' and ')} and sign there. The signed copy appears here once everyone has signed.</div>
        : slot ? <form action={action || undefined} style={{ marginTop: 10 }}>
          {!action && <div className="note small" style={{ marginBottom: 6 }}>Preview: this is what {slot.name} sees. The boxes work only from their own login.</div>}
          <fieldset disabled={!action} style={{ border: 0, padding: 0, margin: 0, opacity: action ? 1 : 0.7 }}>
          <input type="hidden" name="contract_id" value={c.id} />
          <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><input type="checkbox" name="consent" value="yes" required style={{ width: 'auto', marginTop: 2 }} />
            <span>I have read this agreement. I agree to sign it electronically and to be bound by it, and I agree that my typed name below is my signature, with the same effect as a handwritten one.</span></label>
          <div className="row" style={{ gap: 8, alignItems: 'end', marginTop: 8 }}>
            <div><label>Type your full name to sign: <b>{slot.name}</b></label><input name="typed" required autoComplete="off" placeholder={slot.name} style={{ width: 280, fontStyle: 'italic' }} /></div>
            <button className="btn">Sign</button>
          </div>
          {slot.title && <div className="sub small" style={{ marginTop: 4 }}>Signing as {slot.name}, {slot.title}.</div>}
          </fieldset>
        </form> : <div className="sub small" style={{ marginTop: 8 }}>Waiting for {(c.signers || []).filter((s, i) => !(c.signatures || []).some((g) => g.slot === i)).map((s) => s.name).join(' and ')} to sign with their own login.</div>}
      </div>); })}
    {signed.length > 0 && <>{waiting.length > 0 && <h3 style={{ marginTop: 14 }}>Signed</h3>}
      <table className="tight"><tbody>{signed.map((c) => <tr key={c.id}><td>{c.title}</td><td className="small">Signed {when(c.signed_at)}</td>
        <td>{c.signedUrl && <a href={c.signedUrl} target="_blank" rel="noreferrer">Download signed copy</a>}</td></tr>)}</tbody></table></>}
  </div>);
}

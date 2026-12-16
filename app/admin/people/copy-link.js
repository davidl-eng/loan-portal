'use client';
import { useState } from 'react';
import { inviteLink } from './actions';

// "Copy invite link": makes a fresh one-time login link and copies it, for sending by text or your own email.
export function CopyInviteLink({ profileId }) {
  const [st, setSt] = useState(null), [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true); const r = await inviteLink(profileId); setBusy(false); setSt(r);
    if (r.link) { try { await navigator.clipboard.writeText(r.link); setSt({ ...r, copied: true }); } catch { /* shown below to copy by hand */ } }
  }
  return (<div style={{ marginTop: 4 }}>
    <button type="button" className="btn s" onClick={go} disabled={busy}>{busy ? 'Making link…' : 'Copy invite link'}</button>
    {st?.error && <div className="small" style={{ color: 'var(--bad)' }}>{st.error}</div>}
    {st?.link && <div className="small" style={{ maxWidth: 340 }}>{st.copied ? 'Copied. ' : 'Copy this: '}Send it only to {st.email}. Good for 24 hours, works once; making a new one cancels this one.
      <input readOnly value={st.link} onFocus={(e) => e.target.select()} style={{ marginTop: 4, fontSize: 11 }} /></div>}
  </div>);
}

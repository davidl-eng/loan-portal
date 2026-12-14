'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { COMPANY } from '@/lib/config';

// Two-factor sign-in with an authenticator app. Staff must pass this before seeing any account.
export default function Mfa() {
  const [factor, setFactor] = useState(null); // { id, qr?, secret? }
  const [enrolling, setEnrolling] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { (async () => {
    const sb = supabaseBrowser();
    const { data, error } = await sb.auth.mfa.listFactors();
    if (error) { setMsg(error.message); return; }
    const verified = data.totp.find((f) => f.status === 'verified');
    if (verified) { setFactor({ id: verified.id }); return; }
    // Clear any half-finished setup, then start a fresh one.
    for (const f of data.all.filter((f) => f.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: f.id });
    const r = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator ' + Date.now() });
    if (r.error) { setMsg(r.error.message); return; }
    setEnrolling(true);
    setFactor({ id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret });
  })(); }, []);

  async function verify(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const { error } = await supabaseBrowser().auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
    if (error) { setBusy(false); setMsg('That code did not work. Check the time on your phone and try the newest code.'); return; }
    const next = new URLSearchParams(location.search).get('next');
    location.href = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  }

  return (
    <main><div className="card login">
      <div className="logo" style={{ marginBottom: 14 }}><i />{COMPANY}</div>
      <h1>Two-factor sign-in</h1>
      {!factor && !msg && <p className="sub">Loading…</p>}
      {factor && enrolling && <>
        <p className="sub">Scan this code with an authenticator app (Google Authenticator, Microsoft Authenticator or 1Password), then enter the 6-digit code it shows.</p>
        <img className="qr" src={factor.qr} alt="Authenticator setup code" />
        <p className="sub small">Can't scan? Enter this key in the app: <span className="mono">{factor.secret}</span></p>
      </>}
      {factor && !enrolling && <p className="sub">Enter the 6-digit code from your authenticator app.</p>}
      {factor && <form onSubmit={verify}>
        <label>Code</label>
        <input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value)} />
        <button className="btn p" style={{ width: '100%', marginTop: 16 }} disabled={busy}>{busy ? 'Checking…' : 'Verify'}</button>
      </form>}
      {msg && <div className="err">{msg}</div>}
      <form action="/signout" method="post" style={{ marginTop: 14 }}><button className="btn s">Sign out</button></form>
    </div></main>
  );
}

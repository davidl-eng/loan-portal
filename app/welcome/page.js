'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { COMPANY } from '@/lib/config';

// Invitation and password-reset links land here. The one-time link is only used when the person
// clicks "Continue", so email security scanners that open links in advance can't use it up.
export default function Welcome() {
  const [step, setStep] = useState('loading'); // loading | continue | password | error
  const [pending, setPending] = useState(null);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const expired = 'This link has expired or was already used. Ask us to send a new one, or use "Forgot password?" on the sign-in page.';

  useEffect(() => { (async () => {
    const sb = supabaseBrowser();
    const q = new URLSearchParams(location.search);
    const h = new URLSearchParams(location.hash.slice(1));
    if (q.get('token_hash')) {
      const type = ['invite', 'recovery', 'magiclink', 'signup'].includes(q.get('type')) ? q.get('type') : 'invite';
      setPending({ token_hash: q.get('token_hash'), type }); history.replaceState(null, '', '/welcome'); setStep('continue'); return;
    }
    if (h.get('error_description')) { setMsg(expired); setStep('error'); return; }
    if (h.get('access_token')) {
      const { error } = await sb.auth.setSession({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token') });
      history.replaceState(null, '', '/welcome');
      if (error) { setMsg(expired); setStep('error'); return; }
    }
    const { data } = await sb.auth.getUser();
    if (!data.user) { setMsg(expired); setStep('error'); return; }
    setStep('password');
  })(); }, []);

  async function go() {
    setBusy(true);
    const { error } = await supabaseBrowser().auth.verifyOtp(pending);
    setBusy(false);
    if (error) { setMsg(expired); setStep('error'); return; }
    setStep('password');
  }
  async function save(e) {
    e.preventDefault(); setMsg(''); setBusy(true);
    const { error } = await supabaseBrowser().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) {
      if (/aal2|assurance/i.test(error.message)) { location.href = '/mfa?next=/welcome'; return; }
      setMsg(error.message); return;
    }
    location.href = '/';
  }
  return (
    <main><div className="card login">
      <div className="logo" style={{ marginBottom: 14 }}><i />{COMPANY}</div>
      <h1>Welcome</h1>
      {step === 'loading' && <p className="sub">One moment…</p>}
      {step === 'continue' && <>
        <p className="sub">Click continue to set your password.</p>
        <button className="btn p" style={{ width: '100%', marginTop: 8 }} disabled={busy} onClick={go}>{busy ? 'Checking…' : 'Continue'}</button>
      </>}
      {step === 'password' && <form onSubmit={save}>
        <p className="sub">Choose a password for your login.</p>
        <label>Password</label>
        <input type="password" autoComplete="new-password" required minLength={12} value={pw} onChange={(e) => setPw(e.target.value)} />
        <div className="sub small">At least 12 characters.</div>
        {msg && <div className="err">{msg}</div>}
        <button className="btn p" style={{ width: '100%', marginTop: 16 }} disabled={busy}>Save and continue</button>
      </form>}
      {step === 'error' && <><div className="err">{msg}</div><a href="/login" style={{ display: 'block', marginTop: 12 }}>Go to sign in</a></>}
    </div></main>
  );
}

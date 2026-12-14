'use client';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { COMPANY } from '@/lib/config';

export default function Login() {
  const [mode, setMode] = useState('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState(() => (typeof location !== 'undefined' && new URLSearchParams(location.search).get('err')) || '');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault(); setBusy(true); setMsg('');
    const sb = supabaseBrowser();
    if (mode === 'reset') {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + '/auth/callback?next=/reset' });
      setBusy(false); setMsg(error ? error.message : 'If that email has a login, a reset link is on its way.'); return;
    }
    if (mode === 'up') {
      const { data, error } = await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.origin + '/auth/callback' } });
      setBusy(false);
      if (error) { setMsg(error.message); return; }
      if (!data.session) { setMsg('Check your email for a link to confirm your login.'); return; }
      location.href = '/'; return;
    }
    const { error } = await sb.auth.signInWithPassword({ email, password: pw });
    if (error) { setBusy(false); setMsg(error.message); return; }
    location.href = '/';
  }

  return (
    <main><div className="card login">
      <div className="logo" style={{ marginBottom: 14 }}><i />{COMPANY}</div>
      <h1>{mode === 'up' ? 'Create your login' : mode === 'reset' ? 'Reset your password' : 'Sign in'}</h1>
      <form onSubmit={submit}>
        <label>Email</label>
        <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode !== 'reset' && <>
          <label>Password</label>
          <input type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} required minLength={mode === 'up' ? 12 : 1}
            value={pw} onChange={(e) => setPw(e.target.value)} />
          {mode === 'up' && <div className="sub small">At least 12 characters.</div>}
        </>}
        {msg && <div className="err">{msg}</div>}
        <button className="btn p" style={{ width: '100%', marginTop: 16 }} disabled={busy}>
          {busy ? 'Please wait…' : mode === 'up' ? 'Create login' : mode === 'reset' ? 'Send reset link' : 'Sign in'}
        </button>
      </form>
      <div className="row small" style={{ marginTop: 14 }}>
        {mode !== 'in' && <a href="#" onClick={(e) => { e.preventDefault(); setMode('in'); setMsg(''); }}>Back to sign in</a>}
        {mode === 'in' && <a href="#" onClick={(e) => { e.preventDefault(); setMode('reset'); setMsg(''); }}>Forgot password?</a>}
        <span className="sp" />
        {mode === 'in' && <a href="#" onClick={(e) => { e.preventDefault(); setMode('up'); setMsg(''); }}>Create a login</a>}
      </div>
    </div></main>
  );
}

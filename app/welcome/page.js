'use client';
import { useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { COMPANY } from '@/lib/config';

// Invitation links land here: sign in from the link, then choose a password.
export default function Welcome() {
  const [ready, setReady] = useState(false);
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { (async () => {
    const sb = supabaseBrowser();
    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('error_description')) { setMsg(h.get('error_description') + '. Ask us to send a new invitation.'); return; }
    if (h.get('access_token')) {
      const { error } = await sb.auth.setSession({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token') });
      history.replaceState(null, '', '/welcome');
      if (error) { setMsg('This invitation link has expired. Ask us to send a new one.'); return; }
    }
    const { data } = await sb.auth.getUser();
    if (!data.user) { setMsg('This invitation link has expired or was already used. Ask us to send a new one, or sign in if you already chose a password.'); return; }
    setReady(true);
  })(); }, []);
  async function save(e) {
    e.preventDefault(); setMsg('');
    const { error } = await supabaseBrowser().auth.updateUser({ password: pw });
    if (error) { setMsg(error.message); return; }
    location.href = '/';
  }
  return (
    <main><div className="card login">
      <div className="logo" style={{ marginBottom: 14 }}><i />{COMPANY}</div>
      <h1>Welcome</h1>
      {ready && <form onSubmit={save}>
        <p className="sub">Choose a password for your login.</p>
        <label>Password</label>
        <input type="password" autoComplete="new-password" required minLength={12} value={pw} onChange={(e) => setPw(e.target.value)} />
        <div className="sub small">At least 12 characters.</div>
        <button className="btn p" style={{ width: '100%', marginTop: 16 }}>Save and continue</button>
      </form>}
      {!ready && !msg && <p className="sub">One moment…</p>}
      {msg && <div className="err">{msg}</div>}
      {msg && <a href="/login" style={{ display: 'block', marginTop: 12 }}>Go to sign in</a>}
    </div></main>
  );
}

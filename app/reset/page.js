'use client';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';

export default function Reset() {
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  async function submit(e) {
    e.preventDefault(); setMsg('');
    const { error } = await supabaseBrowser().auth.updateUser({ password: pw });
    if (!error) { location.href = '/'; return; }
    if (/aal2|AAL2|assurance/i.test(error.message)) { location.href = '/mfa?next=/reset'; return; }
    setMsg(error.message);
  }
  return (
    <main><div className="card login">
      <h1>Choose a new password</h1>
      <form onSubmit={submit}>
        <label>New password</label>
        <input type="password" autoComplete="new-password" required minLength={12} value={pw} onChange={(e) => setPw(e.target.value)} />
        <div className="sub small">At least 12 characters.</div>
        {msg && <div className="err">{msg}</div>}
        <button className="btn p" style={{ width: '100%', marginTop: 16 }}>Save password</button>
      </form>
    </div></main>
  );
}

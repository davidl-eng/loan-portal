'use client';
import { useState } from 'react';
import { ROLE_LABELS } from '@/lib/config';

// Role picker; choosing "Customer" shows the account to link.
export default function RoleAccount({ accounts, role = '', accountId = '', compact }) {
  const [r, setR] = useState(role || '');
  const roleSel = <select name="role" required value={r} onChange={(e) => setR(e.target.value)} style={compact ? { width: 'auto' } : undefined}>
    <option value="" disabled>Choose…</option>{Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>;
  const acctSel = r === 'customer' && <select name="account_id" required defaultValue={accountId || ''} style={compact ? { width: 'auto', maxWidth: 220 } : undefined}>
    <option value="" disabled>Choose account…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.deal_id} · {a.name}</option>)}</select>;
  if (compact) return <>{roleSel}{acctSel}</>;
  return <><div><label>Access</label>{roleSel}</div>{acctSel && <div><label>Account they can see</label>{acctSel}</div>}</>;
}

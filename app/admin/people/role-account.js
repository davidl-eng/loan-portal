'use client';
import { useState } from 'react';
import { ROLE_LABELS } from '@/lib/config';

// Role picker; Customer, Syndicator and Broker each need the record the login is tied to.
const LINK = { customer: ['account_id', 'Account they can see', 'Choose account…'], syndicator: ['syndicator_id', 'Syndicator', 'Choose syndicator…'], broker: ['broker_id', 'Broker', 'Choose broker…'] };
export default function RoleAccount({ accounts, syndicators = [], brokers = [], role = '', accountId = '', syndicatorId = '', brokerId = '', compact }) {
  const [r, setR] = useState(role || '');
  const roleSel = <select name="role" required value={r} onChange={(e) => setR(e.target.value)} style={compact ? { width: 'auto' } : undefined}>
    <option value="" disabled>Choose…</option>{Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>;
  const l = LINK[r]; const opts = r === 'customer' ? accounts.map((a) => [a.id, `${a.deal_id} · ${a.name}`]) : r === 'syndicator' ? syndicators.map((s) => [s.id, s.name]) : brokers.map((b) => [b.id, b.name]);
  const cur = r === 'customer' ? accountId : r === 'syndicator' ? syndicatorId : brokerId;
  const linkSel = l && <select key={r} name={l[0]} required defaultValue={cur || ''} style={compact ? { width: 'auto', maxWidth: 220 } : undefined}>
    <option value="" disabled>{l[2]}</option>{!compact && r !== 'customer' && <option value="new">+ New {r} (from the name and email above)</option>}{opts.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
  if (compact) return <>{roleSel}{linkSel}</>;
  return <><div><label>Access</label>{roleSel}</div>{linkSel && <div><label>{l[1]}</label>{linkSel}</div>}</>;
}

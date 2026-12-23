'use client';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { pdfLines } from '@/lib/pdftext';
import { mapApplication, pairsFromRows } from '@/lib/appparse.mjs';
import { contractTerms } from '@/lib/contractparse.mjs';

const LABEL = { legal_name: 'Legal name', dba: 'DBA', ein: 'Tax ID (EIN)', entity_type: 'Entity type', industry: 'Industry', start_date: 'Business started', address: 'Business address',
  city: 'City', state: 'State', zip: 'ZIP', website: 'Website', monthly_revenue: 'Monthly revenue' };

// Reads the application (and the signed agreement) already saved on the deal and offers their business and owner details
// for the fields that are still blank. SSNs, dates of birth and ID numbers are never read into the deal.
export default function FillEntity({ accountId, docs, missing, action }) {
  const [busy, setBusy] = useState(false), [found, setFound] = useState(null), [err, setErr] = useState('');
  async function read() {
    setBusy(true); setErr('');
    const sb = supabaseBrowser(), out = {}; let owners = [];
    try {
      for (const d of docs) {
        const { data: blob, error } = await sb.storage.from('deal-docs').download(d.file_path);
        if (error || !blob) continue;
        const { lines, rows } = await pdfLines(blob);
        if (d.kind === 'application') {
          const r = mapApplication(pairsFromRows(rows)), f = r.fields;
          for (const k of Object.keys(LABEL)) if (f[k] != null && f[k] !== '' && out[k] == null) out[k] = f[k];
          if (f.monthly_revenue == null && f.annual_revenue && out.monthly_revenue == null) out.monthly_revenue = Math.round(f.annual_revenue / 12);
          if (!owners.length && r.owners.length) owners = r.owners.map((o) => ({ name: o.name, title: o.title, ownership: o.ownership, email: o.email, cell: o.cell, address: o.address }));
        } else {
          const t = contractTerms(lines).terms || {};
          if (t.legalName && out.legal_name == null) out.legal_name = t.legalName;
          if (t.dba && out.dba == null) out.dba = t.dba;
          if (t.ein && out.ein == null) out.ein = t.ein;
        }
      }
    } catch (e) { setErr('Could not read the documents: ' + (e.message || e)); }
    const keep = Object.fromEntries(Object.entries(out).filter(([k]) => missing.includes(k)));
    setFound({ fields: keep, owners: missing.includes('owners') ? owners.filter((o) => o.name) : [] });
    setBusy(false);
  }
  const n = found ? Object.keys(found.fields).length + found.owners.length : 0;
  return (<div className="note" style={{ marginTop: 10 }}>
    <b>Merchant details missing:</b> {missing.map((k) => k === 'owners' ? 'owners' : (LABEL[k] || k).toLowerCase()).join(', ')}. Documents and draw confirmations use these.
    {!found && <> <button type="button" className="btn s" onClick={read} disabled={busy}>{busy ? 'Reading…' : `Fill from the ${docs.map((d) => d.kind === 'application' ? 'application' : 'signed agreement').filter((x, i, s) => s.indexOf(x) === i).join(' and ')} on file`}</button></>}
    {err && <div className="err" style={{ marginTop: 6 }}>{err}</div>}
    {found && (n === 0 ? <div className="small" style={{ marginTop: 6 }}>Nothing new could be read from the documents. Fill them in under Edit account.</div>
      : <form action={action} style={{ marginTop: 8 }}>
        <input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="data" value={JSON.stringify(found)} />
        <table className="tight"><tbody>
          {Object.entries(found.fields).map(([k, v]) => <tr key={k}><td>{LABEL[k]}</td><td><b>{String(v)}</b></td></tr>)}
          {found.owners.map((o, i) => <tr key={i}><td>Owner {i + 1}</td><td><b>{o.name}</b>{[o.title, o.ownership != null && o.ownership !== '' ? o.ownership + '%' : '', o.email].filter(Boolean).map((x) => ' · ' + x).join('')}</td></tr>)}
        </tbody></table>
        <div className="sub small">Check these against the documents. Only blank fields are filled; nothing already on the deal changes.</div>
        <button className="btn s p" style={{ marginTop: 6 }}>Save these to the deal</button>
      </form>)}
  </div>);
}

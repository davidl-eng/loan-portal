'use client';
import { useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase/client';
import { findEntities } from '@/lib/bgparse.mjs';

// Cross-collateral entities (entity guarantors) on the deal, with suggestions read from a dropped background report.
export function EntityEditor({ accountId, entities, orgState, exclude, action }) {
  const [list, setList] = useState(entities || []), [name, setName] = useState(''), [sugg, setSugg] = useState(null);
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false), [keep, setKeep] = useState(true);
  const has = (n) => list.some((e) => e.name.toUpperCase() === n.toUpperCase());
  const add = (n, status = '', state = '', type = '') => { n = n.replace(/\s+/g, ' ').trim(); if (n && !has(n)) setList((l) => [...l, { name: n, status, state, type }]); };

  async function readReport(file) {
    if (!file) return; setMsg('');
    if (file.type !== 'application/pdf') return setMsg('Drop the background report as a PDF.');
    setBusy(true);
    try {
      const { pdfLines } = await import('@/lib/pdftext');
      const { lines, pages } = await pdfLines(file, undefined, 80);
      const found = findEntities(lines, exclude).filter((e) => !has(e.name));
      setSugg(found.map((e) => ({ ...e, on: !/INACTIVE|DISSOLVED|REVOKED|FORFEITED|CANCEL|WITHDRAWN/.test(e.status) })));
      if (!lines.length) setMsg('No text found: this looks like a scanned report. Type the entities in instead.');
      else setMsg(`Read ${Math.min(pages, 80)} page${pages === 1 ? '' : 's'}: ${found.length} business ${found.length === 1 ? 'name' : 'names'} found. Tick the ones to add.`);
      if (keep) {
        const sb = supabaseBrowser(), path = `deals/${accountId}/${crypto.randomUUID()}.pdf`;
        const u = await sb.storage.from('deal-docs').upload(path, file, { contentType: 'application/pdf' });
        if (!u.error) { const { data: { user } } = await sb.auth.getUser(); await sb.from('account_docs').insert({ account_id: accountId, kind: 'background', file_path: path, file_name: file.name.slice(0, 120), uploaded_by: user?.email || null }); }
      }
    } catch (e) { setMsg('Could not read that PDF: ' + e.message); }
    setBusy(false);
  }

  return (<form action={action}>
    <input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="entities" value={JSON.stringify(list)} />
    <div className="row" style={{ gap: 8, alignItems: 'end' }}>
      <div><label>State of organization</label><input name="org_state" defaultValue={orgState || ''} placeholder="e.g. Oklahoma" style={{ width: 160 }} /></div>
      <div style={{ flex: 1, minWidth: 220 }}><label>Add an entity guarantor</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Legal name, e.g. SAMPLE LOGISTICS LLC"
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(name); setName(''); } }} /></div>
      <button type="button" className="btn s" onClick={() => { add(name); setName(''); }}>Add</button>
    </div>
    <table className="tight" style={{ marginTop: 8 }}><tbody>
      {list.map((e, i) => <tr key={e.name}><td>{i + 1}.</td><td><b>{e.name}</b><span className="sub small">{[e.state, e.type, e.status].filter(Boolean).map((x) => ' · ' + x.toLowerCase()).join('')}</span></td>
        <td><button type="button" className="btn s" onClick={() => setList((l) => l.filter((x) => x !== e))}>Remove</button></td></tr>)}
      {!list.length && <tr><td className="empty">No cross-collateral entities yet.</td></tr>}
    </tbody></table>
    <div className="dropzone" style={{ marginTop: 10, padding: 12, border: '1px dashed var(--line, #c5ccd8)', borderRadius: 8 }}
      onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); readReport(e.dataTransfer.files[0]); }}>
      <label className="btn s" style={{ margin: 0 }}>{busy ? 'Reading…' : 'Drop a background report (PDF) to find entities'}
        <input type="file" accept="application/pdf" style={{ display: 'none' }} onChange={(e) => { readReport(e.target.files[0]); e.target.value = ''; }} /></label>
      <label className="small" style={{ marginLeft: 10, display: 'inline-flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} style={{ width: 'auto' }} /> Also save the report on the deal</label>
      <div className="sub small" style={{ marginTop: 4 }}>The report is read in your browser. Only business names are picked up; SSNs and other personal details are not copied.</div>
      {msg && <div className="small" style={{ marginTop: 6 }}>{msg}</div>}
      {sugg?.length > 0 && <div style={{ marginTop: 6 }}>
        {sugg.map((s, i) => <label key={s.name} className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={s.on} style={{ width: 'auto' }} onChange={(e) => setSugg((x) => x.map((y, j) => (j === i ? { ...y, on: e.target.checked } : y)))} />
          {s.name}<span className="sub">{[s.state, s.type, s.status].filter(Boolean).map((x) => ' · ' + x.toLowerCase()).join('')}{s.count > 1 ? ` · named ${s.count} times` : ''}</span></label>)}
        <button type="button" className="btn s" style={{ marginTop: 6 }} onClick={() => { sugg.filter((s) => s.on).forEach((s) => add(s.name, s.status, s.state, s.type)); setSugg(null); setMsg('Added. Click Save entities to keep them.'); }}>Add ticked</button>
      </div>}
    </div>
    <button className="btn" style={{ marginTop: 10 }}>Save entities</button>
  </form>);
}

'use client';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { matchBankRows, BK_COLS, RCODES } from '@/lib/ach.mjs';
import { createAchBatch, downloadBatch, postBankRows, revealBankNumber } from './actions';

const money = (x) => (x < 0 ? '−' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function save(blob, name) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const saveText = (text, name) => save(new Blob([text], { type: 'text/plain' }), name);

// Excel export. sheets: [{ sheet: 'Name', data: [[header...], [row...]] }]
export function ExcelButton({ name, sheets, label = 'Export to Excel' }) {
  const [busy, setBusy] = useState(false);
  return <button type="button" className="btn" disabled={busy} onClick={async () => {
    setBusy(true);
    try { const { default: write } = await import('write-excel-file/universal'); save(await write(sheets.length === 1 ? sheets[0].data : sheets).toBlob(), name + '.xlsx'); }
    catch (e) { alert('Could not create the Excel file: ' + e.message); }
    setBusy(false);
  }}>{busy ? 'Working…' : label}</button>;
}

export function AchBuilder({ debits, credits, effective, ready }) {
  const [st, act, pending] = useActionState(createAchBatch, null);
  useEffect(() => { if (st?.file) saveText(st.file, st.name); }, [st]);
  const none = !debits.length && !credits.length;
  return (<form action={act}>
    <div className="row" style={{ gap: 10, alignItems: 'flex-end' }}>
      <div><label>Effective (settlement) date</label><input type="date" name="effective" defaultValue={effective} required style={{ width: 'auto' }} /></div>
      <div className="sp" />
      <button className="btn p" disabled={pending || none || !ready}>{pending ? 'Building…' : 'Create batch and download ACH file'}</button>
    </div>
    {!ready && <div className="msg err" style={{ marginTop: 10 }}>Fill in the ACH settings tab first.</div>}
    {st?.error && <div className="msg err" style={{ marginTop: 10 }}>{st.error}</div>}
    {st?.ok && <div className="msg ok" style={{ marginTop: 10 }}>{st.ok} The file downloaded; upload it to the bank, then click <b>Mark sent</b> below.</div>}
    <table style={{ marginTop: 10 }}><thead><tr><th /><th>Deal ID</th><th>Deal</th><th>Type</th><th>Date</th><th>Bank</th><th className="num">Amount</th></tr></thead><tbody>
      {debits.map((x) => <tr key={x.id}><td><input type="checkbox" name="pay" value={x.id} defaultChecked={x.ok} disabled={!x.ok} style={{ width: 'auto' }} /></td><td className="mono">{x.dealId}</td><td>{x.name}</td>
        <td>Debit (collect)</td><td>{x.date}</td><td>{x.ok ? x.bank : <span className="tag bad">No valid bank account</span>}</td><td className="num">{money(x.amount)}</td></tr>)}
      {credits.map((x) => <tr key={x.id}><td><input type="checkbox" name="draw" value={x.id} defaultChecked={x.ok} disabled={!x.ok} style={{ width: 'auto' }} /></td><td className="mono">{x.dealId}</td><td>{x.name}</td>
        <td>Credit (fund draw {x.n})</td><td>{x.date}</td><td>{x.ok ? x.bank : <span className="tag bad">No valid bank account</span>}</td><td className="num">−{money(x.amount)}</td></tr>)}
      {none && <tr><td colSpan={7} className="empty">Nothing waiting. Pending ACH debits and unfunded draws show up here.</td></tr>}
    </tbody></table>
  </form>);
}

export function BatchDownload({ id }) {
  const [busy, setBusy] = useState(false);
  return <button type="button" className="btn s" disabled={busy} onClick={async () => {
    setBusy(true); const r = await downloadBatch(id); setBusy(false);
    if (r.error) alert(r.error); else saveText(r.file, r.name);
  }}>{busy ? '…' : 'Download file'}</button>;
}

export function RevealNumber({ accountId, last4 }) {
  const [v, setV] = useState(null);
  if (!last4) return <span className="sub">—</span>;
  return <span className="row" style={{ gap: 6 }}><span className="mono">{v || '•••• ' + last4}</span>
    {!v && <button type="button" className="btn s" onClick={async () => { const r = await revealBankNumber(accountId); if (r.error) alert(r.error); else setV(r.number); }}>Show full number</button>}</span>;
}

function parseText(t) { return String(t).split(/\r?\n/).filter((l) => l.trim()).map((l) => (l.includes('\t') ? l.split('\t') : l.split(',')).map((c) => c.replace(/^"|"$/g, '').trim())); }

export function BankImport({ accounts }) {
  const [src, setSrc] = useState(null); const [assign, setAssign] = useState({}); const [paste, setPaste] = useState('');
  const [st, act, pending] = useActionState(postBankRows, null);
  useEffect(() => { if (st?.ok) { setSrc(null); setAssign({}); setPaste(''); } }, [st]);
  const rows = useMemo(() => (src ? matchBankRows(src.aoa, accounts, assign) : []), [src, accounts, assign]);
  const K = { clear: ['ok', 'Cleared'], new: ['ok', 'New payment'], ret: ['bad', 'Bounce'], dup: ['', 'Duplicate'], bad: ['warn', 'Needs attention'] };
  const cnt = (k) => rows.filter((x) => x.kind === k); const sum = (a) => money(a.reduce((s, x) => s + x.amount, 0));
  const nPost = rows.filter((x) => ['clear', 'new', 'ret'].includes(x.kind)).length;
  const onFile = async (f) => {
    if (!f) return;
    try {
      if (/\.xlsx$/i.test(f.name)) { const { readSheet } = await import('read-excel-file/universal-single-thread'); setSrc({ aoa: await readSheet(f), name: f.name }); }
      else if (/\.(csv|txt)$/i.test(f.name)) setSrc({ aoa: parseText(await f.text()), name: f.name });
      else alert('Use an .xlsx, .csv or .txt file. For an old .xls file, open it in Excel and save it as .xlsx.');
    } catch (e) { alert('Could not read that file: ' + e.message); }
    setAssign({});
  };
  return (<>
    <div className="card">
      <h2>Post bank activity: cleared payments and bounces</h2>
      <p className="sub small" style={{ maxWidth: 860 }}>One row per item with the deal's <b>Deal ID</b> and a <b>Code</b>: <span className="mono">CLEARED</span> or the return reason (<span className="mono">R01</span>, <span className="mono">R08</span> …).
        Cleared rows confirm the pending debit (or add a new payment); bounce rows mark the matching payment returned and add the returned-payment fee. Columns: {BK_COLS.join(', ')}. Column order doesn't matter if the first row has headers.</p>
      <div className="row" style={{ gap: 8 }}>
        <ExcelButton name="Bank activity template" label="Get template" sheets={[{ sheet: 'Bank activity', data: [BK_COLS, [accounts[0]?.dealId || 'LOC-1001', '12/15/2026', 4875, 'CLEARED', 'TRACE-0001', ''], [accounts[0]?.dealId || 'LOC-1001', '12/15/2026', 2500, 'R01', 'TRACE-0002', 'Insufficient funds']] }]} />
        <label className="btn" style={{ margin: 0 }}>Choose Excel or CSV file<input type="file" accept=".xlsx,.csv,.txt" style={{ display: 'none' }} onChange={(e) => { onFile(e.target.files[0]); e.target.value = ''; }} /></label>
        <span className="sub small">or paste rows copied from Excel:</span>
      </div>
      <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Deal ID\tDate\tAmount\tCode\tTrace / reference'} style={{ marginTop: 8 }} />
      <div className="row" style={{ marginTop: 8 }}><div className="sp" /><button type="button" className="btn" disabled={!paste.trim()} onClick={() => { setSrc({ aoa: parseText(paste), name: 'Pasted rows' }); setAssign({}); }}>Sort pasted rows</button></div>
      {st?.error && <div className="msg err" style={{ marginTop: 10 }}>{st.error}</div>}
      {st?.ok && <div className="msg ok" style={{ marginTop: 10 }}>{st.ok}</div>}
    </div>
    {src && <>
      <div className="grid g6" style={{ marginTop: 14 }}>
        {[['Cleared, matched', 'clear'], ['New payments', 'new'], ['Bounces', 'ret'], ['Duplicates (skipped)', 'dup'], ['Needs attention', 'bad']].map(([l, k]) =>
          <div className="card kpi" key={k}><div className="l">{l}</div><div className="v">{sum(cnt(k))}</div><div className="s">{cnt(k).length} row{cnt(k).length === 1 ? '' : 's'}</div></div>)}
      </div>
      <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}>
        <form action={act} className="row" style={{ marginBottom: 8 }}>
          <b>Preview: {src.name}</b><span className="sub small">Nothing is posted until you click Post.</span><div className="sp" />
          <input type="hidden" name="aoa" value={JSON.stringify(src.aoa)} /><input type="hidden" name="assign" value={JSON.stringify(assign)} /><input type="hidden" name="file" value={src.name} />
          <button type="button" className="btn" onClick={() => setSrc(null)}>Cancel</button>
          <button className="btn p" disabled={!nPost || pending}>{pending ? 'Posting…' : `Post ${nPost} row${nPost === 1 ? '' : 's'} to ledgers`}</button>
        </form>
        <table className="tight"><thead><tr><th>Row</th><th>Deal ID</th><th>Deal</th><th>Date</th><th className="num">Amount</th><th>Code</th><th>Trace / ref</th><th>Result</th></tr></thead><tbody>
          {rows.slice().sort((p, q) => (!p.name - !q.name) || (p.name || '').localeCompare(q.name || '') || p.n - q.n).map((x) => <tr key={x.n}>
            <td>{x.n}</td><td className="mono">{x.dealId || x.dealRaw}</td>
            <td>{x.name || <select value={assign[x.n] || ''} onChange={(e) => setAssign({ ...assign, [x.n]: e.target.value })} style={{ width: 'auto' }}><option value="">Assign to deal…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.dealId} {a.name}</option>)}</select>}</td>
            <td className="nw">{x.date || ''}</td><td className="num">{x.amount ? money(x.amount) : ''}</td><td className="mono">{x.code === '?' ? x.codeRaw : x.code}</td><td>{x.ref}</td>
            <td><span className={'tag ' + K[x.kind][0]}>{K[x.kind][1]}</span> <span className="small">{x.res}</span></td></tr>)}
        </tbody></table>
      </div>
    </>}
  </>);
}
export { RCODES };

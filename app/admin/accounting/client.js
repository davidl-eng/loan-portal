'use client';
import { useActionState, useEffect, useMemo, useState } from 'react';
import { matchBankRows, BK_COLS, RCODES, ALL_DEBITS_HEAD } from '@/lib/ach.mjs';
import { createAchBatch, downloadBatch, postBankRows, revealBankNumber, recordSheetFile, allDebitsSheet } from './actions';
import { buildFile, readFile, parseDebitSheet, sheetBatches, brandTotals, TOTAL_ROWS, WEEKDAYS } from '@/lib/nacha.mjs';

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

export function RevealNumber({ accountId, bankId, last4 }) {
  const [v, setV] = useState(null);
  if (!last4) return <span className="sub">—</span>;
  return <span className="row" style={{ gap: 6 }}><span className="mono">{v || '•••• ' + last4}</span>
    {!v && <button type="button" className="btn s" onClick={async () => { const r = await revealBankNumber(accountId, bankId); if (r.error) alert(r.error); else setV(r.number); }}>Show full number</button>}</span>;
}

function parseText(t) { return String(t).split(/\r?\n/).filter((l) => l.trim()).map((l) => (l.includes('\t') ? l.split('\t') : l.split(',')).map((c) => c.replace(/^"|"$/g, '').trim())); }

export function BankImport({ accounts, preset, title }) {
  const [src, setSrc] = useState(preset || null);
  const [assign, setAssign] = useState({}); const [paste, setPaste] = useState('');
  useEffect(() => { if (preset) { setSrc(preset); setAssign({}); } }, [preset]);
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
      <h2>{title || 'Post bank activity: cleared payments and bounces'}</h2>
      {!preset && <>
      <p className="sub small" style={{ maxWidth: 860 }}>One row per item with the deal's <b>Deal ID</b> and a <b>Code</b>: <span className="mono">CLEARED</span> or the return reason (<span className="mono">R01</span>, <span className="mono">R08</span> …).
        Cleared rows confirm the pending debit (or add a new payment); bounce rows mark the matching payment returned and add the returned-payment fee. Columns: {BK_COLS.join(', ')}. Column order doesn't matter if the first row has headers.</p>
      <div className="row" style={{ gap: 8 }}>
        <ExcelButton name="Bank activity template" label="Get template" sheets={[{ sheet: 'Bank activity', data: [BK_COLS, [accounts[0]?.dealId || 'LOC-1001', '12/15/2026', 4875, 'CLEARED', 'TRACE-0001', ''], [accounts[0]?.dealId || 'LOC-1001', '12/15/2026', 2500, 'R01', 'TRACE-0002', 'Insufficient funds']] }]} />
        <label className="btn" style={{ margin: 0 }}>Choose Excel or CSV file<input type="file" accept=".xlsx,.csv,.txt" style={{ display: 'none' }} onChange={(e) => { onFile(e.target.files[0]); e.target.value = ''; }} /></label>
        <span className="sub small">or paste rows copied from Excel:</span>
      </div>
      <textarea rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Deal ID\tDate\tAmount\tCode\tTrace / reference'} style={{ marginTop: 8 }} />
      <div className="row" style={{ marginTop: 8 }}><div className="sp" /><button type="button" className="btn" disabled={!paste.trim()} onClick={() => { setSrc({ aoa: parseText(paste), name: 'Pasted rows' }); setAssign({}); }}>Sort pasted rows</button></div>
      </>}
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

// ---------- Daily debit spreadsheet -> ACH file (all in the browser; the sheet is never uploaded) ----------

const nyDate = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const nyTime = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' }).replace(':', '');
const mask = (s) => (s && s.length > 4 ? '••' + s.slice(-4) : s);

export function SheetToAch({ settings, originators }) {
  const [file, setFile] = useState(null); const [sheets, setSheets] = useState([]); const [sheet, setSheet] = useState('');
  const [aoa, setAoa] = useState(null); const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const [eff, setEff] = useState(nyDate()); const [seq, setSeq] = useState(settings.next_trace || 1); const [done, setDone] = useState(null);
  const [check, setCheck] = useState(null); const [showRows, setShowRows] = useState('warn');
  const orig = useMemo(() => Object.fromEntries(originators.filter((o) => o.active).map((o) => [o.code, { companyName: o.company_name, companyId: o.company_id, sec: o.sec }])), [originators]);
  const load = async (f, name) => {
    setErr(''); setBusy('Reading ' + (name || 'sheet') + '…'); setDone(null);
    try { const { readSheet } = await import('read-excel-file/universal-single-thread'); setAoa(await readSheet(f, name)); }
    catch (e) { setErr('Could not read that sheet: ' + e.message); setAoa(null); }
    setBusy('');
  };
  const onFile = async (f) => {
    if (!f) return; setFile(f); setAoa(null); setDone(null); setErr('');
    if (/\.(csv|txt)$/i.test(f.name)) { setSheets([]); setAoa(parseText(await f.text())); return; }
    if (!/\.xlsx$/i.test(f.name)) { setErr('Use the .xlsx workbook or a .csv of the daily debit sheet.'); return; }
    setBusy('Opening workbook…');
    try { const { readSheet } = await import('read-excel-file/universal-single-thread');
      let names = []; try { await readSheet(f, '\u0000none'); } catch (e) { names = e.sheets || []; }
      setSheets(names); const pick = names.find((n) => /debits?\s*$/i.test(n) && /\d/.test(n)) || names[0]; setSheet(pick); await load(f, pick);
    } catch (e) { setErr('Could not open the workbook: ' + e.message); setBusy(''); }
  };
  const P = useMemo(() => (aoa ? parseDebitSheet(aoa) : null), [aoa]);
  const B = useMemo(() => (P?.rows ? sheetBatches(P.rows, orig) : null), [P, orig]);
  const F = useMemo(() => {
    if (!B?.batches.length || !settings.odfi_routing) return null;
    const batches = B.batches.map((b) => ({ ...b, entries: b.entries.map((e) => ({ ...e })) }));
    return buildFile({ odfiRouting: settings.odfi_routing, odfiName: settings.odfi_name, immOrigin: settings.imm_origin || settings.company_id, originName: settings.origin_name,
      refCode: settings.file_ref ?? '', fileDate: nyDate(), hhmm: nyTime(), effective: eff, addenda: settings.addenda !== false, startSeq: Number(seq) || 1 }, batches);
  }, [B, settings, eff, seq]);
  const rows = P?.rows || []; const active = rows.filter((r) => r.active); const frozen = rows.filter((r) => !r.active);
  const warn = active.filter((r) => r.warn.length); const skipped = active.filter((r) => r.warn.some((w) => /check digit|Account number|Amount/.test(w)));
  const shown = showRows === 'warn' ? warn : showRows === 'frozen' ? frozen : rows;
  const download = async () => {
    saveText(F.text, `ACH ${eff} ${file?.name?.replace(/\.[^.]+$/, '') || 'debits'}.txt`);
    const r = await recordSheetFile({ source: (file?.name || '') + (sheet ? ' / ' + sheet : ''), effective: eff, entries: F.totals.count, debit: F.totals.debit, credit: F.totals.credit,
      firstTrace: Number(seq), lastTrace: F.nextSeq - 1, batches: F.totals.batches });
    setDone(r.error ? { error: 'File downloaded, but the totals were not saved: ' + r.error } : { ok: true }); if (!r.error) setSeq(F.nextSeq);
  };
  const onCheck = async (f) => { if (!f) return; const R = readFile(await f.text()); setCheck({ name: f.name, R }); };
  return (<>
    <div className="card">
      <h2>Daily ACH file from your debit spreadsheet</h2>
      <p className="sub small" style={{ maxWidth: 900 }}>Choose the master ACH workbook (or a CSV of the day's debit tab). Active rows are grouped into one batch per <b>Batch Descrip</b> (OrngPmt, EpicPmt …), the same way your bank file is built.
        Check the totals, then download the file for the bank. <b>The spreadsheet is read in this browser only: it is not uploaded or saved.</b> Only the totals are kept, for the history below.</p>
      <div className="row" style={{ gap: 8 }}>
        <label className="btn p" style={{ margin: 0 }}>Choose workbook or CSV<input type="file" accept=".xlsx,.csv,.txt" style={{ display: 'none' }} onChange={(e) => { onFile(e.target.files[0]); e.target.value = ''; }} /></label>
        {sheets.length > 1 && <select value={sheet} onChange={(e) => { setSheet(e.target.value); load(file, e.target.value); }} style={{ width: 'auto' }}>{sheets.map((n) => <option key={n}>{n}</option>)}</select>}
        {file && <span className="sub small">{file.name}</span>}{busy && <span className="sub small">{busy}</span>}
      </div>
      {err && <div className="msg err" style={{ marginTop: 10 }}>{err}</div>}
      {P?.error && <div className="msg err" style={{ marginTop: 10 }}>{P.error}</div>}
    </div>
    {P?.rows && <>
      <div className="grid g6" style={{ marginTop: 14 }}>
        <div className="card kpi"><div className="l">Debits in file</div><div className="v">{F ? F.totals.count : 0}</div><div className="s">{active.length} active rows · {frozen.length} frozen skipped</div></div>
        <div className="card kpi"><div className="l">File total</div><div className="v">{money(F ? F.totals.debit : 0)}</div><div className="s">debits</div></div>
        <div className="card kpi"><div className="l">Batches</div><div className="v">{F ? F.totals.batches.length : 0}</div><div className="s">one per funder</div></div>
        <div className="card kpi"><div className="l">Entry hash</div><div className="v mono" style={{ fontSize: 18 }}>{F ? String(F.totals.hash).padStart(10, '0') : '—'}</div><div className="s">{F ? F.totals.entryAddenda + ' entry + addenda records' : ''}</div></div>
        <div className="card kpi"><div className="l">Rows to review</div><div className="v">{warn.length}</div><div className="s">{skipped.length} left out (bad routing, account or amount)</div></div>
      </div>
      {B?.unknown.length > 0 && <div className="msg err" style={{ marginTop: 14 }}>No company set up for batch description{B.unknown.length > 1 ? 's' : ''} <b>{B.unknown.join(', ')}</b>, so those rows are not in the file. Add {B.unknown.length > 1 ? 'them' : 'it'} under ACH settings → Funder batches.</div>}
      <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}>
        <div className="row"><h3 style={{ margin: 0 }}>Totals by batch: confirm before uploading</h3><div className="sp" />
          <div><label>Effective date</label><input type="date" value={eff} onChange={(e) => setEff(e.target.value)} style={{ width: 'auto' }} /></div>
          <div><label>First trace number</label><input value={seq} onChange={(e) => setSeq(e.target.value.replace(/\D/g, ''))} style={{ width: 110 }} /></div>
        </div>
        <table style={{ marginTop: 10 }}><thead><tr><th>Batch</th><th>Company</th><th>Company ID</th><th className="num">Debits</th><th className="num">Total</th></tr></thead><tbody>
          {(F?.totals.batches || []).map((b) => <tr key={b.desc}><td className="mono">{b.desc}</td><td>{b.companyName}</td><td className="mono">{b.companyId}</td><td className="num">{b.count}</td><td className="num">{money(b.total)}</td></tr>)}
          {F && <tr style={{ fontWeight: 600 }}><td>File</td><td colSpan={2} className="small sub">{settings.odfi_name} · traces {seq}–{F.nextSeq - 1}</td><td className="num">{F.totals.count}</td><td className="num">{money(F.totals.debit)}</td></tr>}
        </tbody></table>
        <div className="row" style={{ marginTop: 12 }}>
          <ExcelButton name={`ACH totals ${eff}`} label="Totals to Excel" sheets={[{ sheet: 'Totals', data: [['Batch', 'Company', 'Company ID', 'Debits', 'Total'], ...(F?.totals.batches || []).map((b) => [b.desc, b.companyName, b.companyId, b.count, b.total]), ['File', settings.odfi_name, '', F?.totals.count || 0, F?.totals.debit || 0]] }]} />
          <div className="sp" />{!settings.odfi_routing && <span className="err">Fill in ACH settings first.</span>}
          <button type="button" className="btn p" disabled={!F || F.bad} onClick={download}>Download ACH file for the bank</button>
        </div>
        {done?.ok && <div className="msg ok" style={{ marginTop: 10 }}>File downloaded and totals saved. Next file starts at trace {seq}. Upload it to the bank, then check the totals the bank shows match the ones above.</div>}
        {done?.error && <div className="msg err" style={{ marginTop: 10 }}>{done.error}</div>}
      </div>
      <BrandTotals rows={rows.filter((r) => r.active)} title="All totals by brand" sub="from this sheet's active rows" />
      <div className="card" style={{ marginTop: 14, overflowX: 'auto' }}>
        <div className="row"><h3 style={{ margin: 0 }}>Rows</h3><div className="sp" />
          <select value={showRows} onChange={(e) => setShowRows(e.target.value)} style={{ width: 'auto' }}><option value="warn">To review ({warn.length})</option><option value="frozen">Frozen, not debited ({frozen.length})</option><option value="all">All ({rows.length})</option></select></div>
        <table className="tight" style={{ marginTop: 8 }}><thead><tr><th>Row</th><th>ID + suffix</th><th>Name</th><th>Batch</th><th>Debit type</th><th>Status</th><th>Routing</th><th>Account</th><th className="num">Amount</th><th>Check</th></tr></thead><tbody>
          {shown.slice(0, 500).map((r) => <tr key={r.n}><td>{r.n}</td><td className="mono">{r.indId}</td><td>{r.name}</td><td className="mono">{r.desc}</td><td className="small">{r.debitType}</td>
            <td><span className={'tag ' + (r.active ? 'ok' : '')}>{r.status}</span></td><td className="mono">{r.routing}</td><td className="mono">{mask(r.account)}</td><td className="num">{money(r.amount || 0)}</td>
            <td className="small">{r.warn.map((w) => <div key={w} className="err" style={{ margin: 0 }}>{w}</div>)}{r.note.map((w) => <div key={w} className="sub">{w}</div>)}</td></tr>)}
          {!shown.length && <tr><td colSpan={10} className="empty">Nothing to review.</td></tr>}
        </tbody></table>
      </div>
    </>}
    <div className="card" style={{ marginTop: 14 }}>
      <h3>Check any ACH file before it goes to the bank</h3>
      <p className="sub small">Reads a NACHA .txt file (from here or from another system) and shows its batches and control totals. Nothing is uploaded.</p>
      <label className="btn" style={{ margin: 0 }}>Choose ACH file<input type="file" accept=".txt,.ach,.nacha" style={{ display: 'none' }} onChange={(e) => { onCheck(e.target.files[0]); e.target.value = ''; }} /></label>
      {check && <div style={{ marginTop: 10 }}>
        {check.R.errors.length > 0 && <div className="msg err">{check.R.errors.slice(0, 5).join('; ')}</div>}
        <table style={{ marginTop: 8 }}><thead><tr><th>Batch</th><th>Company</th><th>Company ID</th><th className="num">Entries</th><th className="num">Total</th></tr></thead><tbody>
          {check.R.batches.map((b, i) => <tr key={i}><td className="mono">{b.desc}</td><td>{b.companyName}</td><td className="mono">{b.companyId}</td><td className="num">{b.count}</td><td className="num">{money(b.total)}</td></tr>)}
          <tr style={{ fontWeight: 600 }}><td>{check.name}</td><td colSpan={2} className="small">File control: {check.R.control ? `${check.R.control.batches} batches · ${check.R.control.entryAddenda} records · hash ${check.R.control.hash} · debits ${money(check.R.control.debit)} · credits ${money(check.R.control.credit)}` : 'missing'}</td>
            <td className="num">{check.R.entries}</td><td className="num">{money(check.R.debit)}</td></tr>
        </tbody></table>
        {check.R.control && <div className={'msg ' + (Math.abs(check.R.control.debit - check.R.debit) < 0.005 ? 'ok' : 'err')} style={{ marginTop: 8 }}>
          {Math.abs(check.R.control.debit - check.R.debit) < 0.005 ? 'Entries add up to the file control total.' : 'Entries do NOT add up to the file control total.'}
          {F && <> Compared with the spreadsheet above: {Math.abs(F.totals.debit - check.R.control.debit) < 0.005 && F.totals.count === check.R.entries ? 'same count and total.' : `spreadsheet ${F.totals.count} debits / ${money(F.totals.debit)} vs file ${check.R.entries} / ${money(check.R.control.debit)}.`}</>}
        </div>}
      </div>}
    </div>
  </>);
}

// Inside the daily cash report's form: downloads the ticked debits as the "All Debits" sheet, ready for the Daily ACH file step.
export function AllDebitsButton() {
  const [st, act, pending] = useActionState(allDebitsSheet, null);
  useEffect(() => { (async () => {
    if (!st?.rows?.length) return;
    const { default: write } = await import('write-excel-file/universal');
    const head = ALL_DEBITS_HEAD.map((v) => ({ value: v, fontWeight: 'bold' }));
    const data = [head, ...st.rows.map((r) => r.map((v, i) => (i === 5 ? { value: v, type: Number, format: '$#,##0.00' } : { value: String(v ?? ''), type: String })))];
    save(await write(data, { sheet: 'All Debits' }).toBlob(), `All Debits ${st.eff || ''}.xlsx`);
  })(); }, [st]);
  return <>{st?.err && <span className="tag bad">{st.err}</span>}{st?.skipped?.length > 0 && <span className="small sub">Left out (no amount or bank account): {st.skipped.join(', ')}</span>}
    <button className="btn" formAction={act} disabled={pending}>{pending ? 'Working…' : 'Download All Debits sheet'}</button></>;
}

// The workbook's "All Totals" tab: per brand, count and total for Daily, each weekday, Next Day and Same Day, then each weekday's batch total.
export function BrandTotals({ rows, title, sub, open = true }) {
  const T = brandTotals(rows); if (!T.brands.length) return null;
  const whens = [...TOTAL_ROWS, ...(T.brands.some((b) => T.cell[b].Other) ? ['Other'] : [])];
  const tot = (w) => T.brands.reduce((s, b) => ({ n: s.n + (T.cell[b][w]?.n || 0), amt: Math.round((s.amt + (T.cell[b][w]?.amt || 0)) * 100) / 100 }), { n: 0, amt: 0 });
  const cellv = (c) => (c && c.n ? <>{money(c.amt)}<div className="sub small">{c.n} debit{c.n === 1 ? '' : 's'}</div></> : <span className="sub">–</span>);
  const label = (w) => (w === 'Daily' || w === 'Other' || w.includes('Day') && w.includes(' ') ? w : `${w} weekly`);
  const xl = [{ sheet: 'All Totals', data: [['', ...T.brands.flatMap((b) => [`${b} count`, `${b} total`]), 'All count', 'All total'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...whens.map((w) => [label(w), ...T.brands.flatMap((b) => [T.cell[b][w]?.n || 0, T.cell[b][w]?.amt || 0]), tot(w).n, tot(w).amt]),
    ...WEEKDAYS.map((d) => [`${d} batch total`, ...T.brands.flatMap((b) => ['', T.batch[b][d]]), '', T.brands.reduce((s, b) => s + T.batch[b][d], 0)])] }];
  return <details className="card" style={{ marginTop: 14, overflowX: 'auto' }} open={open}><summary><b>{title}</b> <span className="sub small">· {sub}</span></summary>
    <div className="row" style={{ marginTop: 6 }}><span className="sub small">Batch total for a weekday = all daily debits plus that weekday's weekly debits.</span><div className="sp" /><ExcelButton name="All totals" label="All totals to Excel" sheets={xl} /></div>
    <table className="tight" style={{ marginTop: 8 }}><thead><tr><th />{T.brands.map((b) => <th key={b} className="num">{b}</th>)}<th className="num">All brands</th></tr></thead><tbody>
      {whens.map((w) => <tr key={w}><td className="nw">{label(w)}</td>{T.brands.map((b) => <td key={b} className="num">{cellv(T.cell[b][w])}</td>)}<td className="num"><b>{cellv(tot(w))}</b></td></tr>)}
      {WEEKDAYS.map((d, k) => <tr key={d} style={{ background: 'var(--okbg, #eaf6ee)', ...(k === 0 ? { borderTop: '2px solid var(--line)' } : {}) }}><td className="nw"><b>{d} batch total</b></td>
        {T.brands.map((b) => <td key={b} className="num">{money(T.batch[b][d])}</td>)}<td className="num"><b>{money(T.brands.reduce((s, b) => s + T.batch[b][d], 0))}</b></td></tr>)}
    </tbody></table></details>;
}

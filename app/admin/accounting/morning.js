'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { sendBounceReport } from './actions';
import { BankImport } from './client';
import { parseRemittance, parseReturns, buildImport, importCsv, bounceEmailRows, namesFromSheet, parseManual, bizAdd, bounceTable, codeColor } from '@/lib/bankreports.mjs';
import { ExcelButton } from './client';

// Everything here runs in the browser: the bank reports are read on this computer and never uploaded.
// Only the deal-name list (no bank numbers) is kept, in this browser, so it need not be loaded every morning.
const NAMES_KEY = 'tl.dealNames.v1';
const money = (n) => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const us = (iso) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '');
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function save(blob, name) { const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 2000); }
const loadNames = () => { try { return JSON.parse(localStorage.getItem(NAMES_KEY) || 'null'); } catch { return null; } };

export function MorningReports({ portalDeals = [] }) {
  const [remit, setRemit] = useState(null), [rets, setRets] = useState(null), [err, setErr] = useState('');
  const [names, setNames] = useState(() => (typeof window === 'undefined' ? null : loadNames()));
  const [manual, setManual] = useState(''), [notes, setNotes] = useState({}), [payDates, setPayDates] = useState(null), [copied, setCopied] = useState('');

  const readText = async (f, kind) => {
    setErr(''); const t = await f.text();
    if (kind === 'remit') { const r = parseRemittance(t); if (!r.items.length) return setErr(`${f.name} doesn't look like an ACH Remittance Advice Detail report.`); setRemit({ ...r, file: f.name }); setPayDates(null); }
    else { const r = parseReturns(t); if (!r.items.length && !/END OF REPORT/.test(t)) return setErr(`${f.name} doesn't look like an ACH Return Item Report.`); setRets({ ...r, file: f.name }); }
  };
  const readNames = async (f) => {
    setErr('');
    try { const { readSheet } = await import('read-excel-file/universal-single-thread'); const m = namesFromSheet(await readSheet(f, 'Deals Names & Codes'));
      if (!m) return setErr('That workbook has no "Deals Names & Codes" tab with Bank Code, Deal Name and Funder columns.');
      const v = { at: new Date().toISOString(), file: f.name, map: m }; localStorage.setItem(NAMES_KEY, JSON.stringify(v)); setNames(v);
    } catch (e) { setErr('Could not read that workbook: ' + (e.message || e)); }
  };
  const onDrop = (files) => { for (const f of files) { if (/\.xlsx$/i.test(f.name)) readNames(f); else f.text().then((t) => readText(f, /RETURN ITEM|ORIGINATOR OF ORIGINAL ENTRY/i.test(t) ? 'ret' : 'remit')); } };

  const effDates = useMemo(() => Object.entries((remit?.items || []).reduce((m, x) => ((m[x.effective] = (m[x.effective] || 0) + 1), m), {})).sort(), [remit]);
  const dates = payDates || (remit ? [remit.date] : []);
  const man = useMemo(() => parseManual(manual), [manual]);
  const rows = useMemo(() => (remit || rets ? buildImport(remit, rets, names?.map || {}, { paymentDates: dates }) : []), [remit, rets, names, dates.join()]);
  const all = useMemo(() => [...rows.filter((r) => r.kind === 'bounce'), ...man.rows.filter((r) => r.amount < 0), ...rows.filter((r) => r.kind === 'payment'), ...man.rows.filter((r) => r.amount > 0)], [rows, man]);
  const email = useMemo(() => bounceEmailRows(rows), [rows]);
  const flags = rows.filter((r) => r.flag), unnamed = names ? rows.filter((r) => !names.map[String(r.id).replace(/-[A-Z]$/, '').toUpperCase()] && r.kind !== 'manual') : [];
  const sum = (k) => all.filter(k).reduce((s, r) => s + r.amount, 0);
  const byCode = email.reduce((m, r) => { const c = r.code.slice(0, 3); m[c] = m[c] || { n: 0, t: 0 }; m[c].n++; m[c].t += r.amount; return m; }, {});
  // Returns on deals that live in the portal (their ACH ID is the Deal ID, e.g. LOC-1003) post straight to that deal's ledger.
  const portalIds = useMemo(() => new Set(portalDeals.map((d) => d.dealId.toUpperCase())), [portalDeals]);
  const portalRets = useMemo(() => (rets?.items || []).filter((x) => portalIds.has(String(x.id).trim().toUpperCase())), [rets, portalIds]);
  const preset = useMemo(() => (portalRets.length ? { name: (rets?.file || 'Return report') + ' (portal deals)', aoa: [['Deal ID', 'Date', 'Amount', 'Code', 'Trace / reference', 'Note'],
    ...portalRets.map((x) => [String(x.id).trim().toUpperCase(), us(x.settlement || rets.date), x.amount, x.code, x.origTrace || '', x.codeText || ''])] } : null), [portalRets, rets]);
  // Debits on portal deals in the remittance report: matched to each deal's pending debit and posted as cleared, after review.
  // A return that comes in later (up to two banking days) still bounces the payment.
  const portalRemit = useMemo(() => (remit?.items || []).filter((x) => portalIds.has(String(x.id).trim().toUpperCase())), [remit, portalIds]);
  const presetRemit = useMemo(() => (portalRemit.length ? { name: (remit?.file || 'Remittance report') + ' (portal deals)', aoa: [['Deal ID', 'Date', 'Amount', 'Code', 'Trace / reference', 'Note'],
    ...portalRemit.map((x) => [String(x.id).trim().toUpperCase(), us(x.effective || remit.date), x.amount, 'CLEARED', x.trace || '', 'ACH remittance report'])] } : null), [portalRemit, remit]);
  const keyOf = (r, i) => `${r.id}|${r.amount}|${r.effective}|${i}`;
  // The bounce report emails itself once per Return Item report; "Send again" resends with your notes.
  const [mail, setMail] = useState(null), tried = useRef('');
  const send = async (manual) => {
    setMail({ busy: true });
    const r = await sendBounceReport({ reportDate: rets?.date || '', manual, rows: email.map((x, i) => ({ ...x, note: notes[keyOf(x, i)] || '' })) });
    setMail(r);
  };
  useEffect(() => {
    if (!rets || !email.length) return;
    const k = `${rets.date}|${email.length}|${email.reduce((t, r) => t + Math.abs(r.amount), 0).toFixed(2)}`;
    if (tried.current === k) return; tried.current = k; send(false);
  }, [rets, email.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' });

  const copyEmail = async () => {
    const { html, text } = bounceTable(email.map((r, i) => ({ ...r, note: notes[keyOf(r, i)] || '' })));
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); }
    catch { await navigator.clipboard.writeText(text); }
    setCopied('Copied. Paste it into the email to the underwriters.'); setTimeout(() => setCopied(''), 4000);
  };
  const emailSheet = [{ sheet: 'Bounce email', data: [['Return Date', 'ID Number', 'Deal Name', 'Funder', 'Amount', 'Effec Entry Date', 'Return Code', 'Account', 'Company', 'Debit Type', 'Notes'].map((v) => ({ value: v, fontWeight: 'bold' })),
    ...email.map((r, i) => [r.returnDate, r.id, r.name, r.funder, r.amount, r.effective, r.code, r.account, r.company, r.debitType, notes[keyOf(r, i)] || ''].map((v, j) => ({ value: [0, 5].includes(j) ? us(v) : v, type: j === 4 ? Number : String, ...(j === 4 ? { format: '$#,##0.00' } : {}) })))] }];
  const importDate = (rets?.date || remit?.date || '').replace(/-/g, '.');

  return (<div className="grid">
    {presetRemit && <BankImport accounts={portalDeals} preset={presetRemit} title={`Post ${portalRemit.length} remittance payment${portalRemit.length === 1 ? '' : 's'} on portal deals to their ledgers (marks them cleared; a later return still bounces them)`} />}
    {remit && !portalRemit.length && portalDeals.length > 0 && <div className="card small">No debits on portal deals in this remittance report.</div>}
    {preset && <BankImport accounts={portalDeals} preset={preset} title={`Post ${portalRets.length} return${portalRets.length === 1 ? '' : 's'} on portal deals to their ledgers`} />}
    {rets && !portalRets.length && portalDeals.length > 0 && <div className="card small">No returns on portal deals in this report. Portal debits with no return clear by themselves after the return window.</div>}
    <div className="card" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onDrop([...e.dataTransfer.files]); }}>
      <h3>Morning bank reports</h3>
      <p className="small">Drop in the two bank reports (you can drop both at once). They're read on this computer only: nothing is uploaded, and account numbers are cut to the last 4 digits as they're read.</p>
      <div className="grid g2" style={{ marginTop: 10 }}>
        <label><b>1. ACH Remittance Advice Detail</b> (.txt)<br /><input type="file" accept=".txt,text/plain" onChange={(e) => e.target.files[0] && readText(e.target.files[0], 'remit')} />
          {remit && <div className="small">✓ {remit.file}: {remit.items.length} debits, {money(remit.items.reduce((s, x) => s + x.amount, 0))}, report date {us(remit.date)}</div>}</label>
        <label><b>2. ACH Return Item Report</b> (.txt)<br /><input type="file" accept=".txt,text/plain" onChange={(e) => e.target.files[0] && readText(e.target.files[0], 'ret')} />
          {rets && <div className="small">✓ {rets.file}: {rets.items.length} returns, {money(rets.items.reduce((s, x) => s + x.amount, 0))}, report date {us(rets.date)}</div>}</label>
      </div>
      <div style={{ marginTop: 10 }} className="small"><b>Deal names:</b> {names ? <>from {names.file} ({Object.keys(names.map).length.toLocaleString()} deals, loaded {new Date(names.at).toLocaleDateString()}). </> : <>not loaded. Names, funders and collectors come from the "Deals Names & Codes" tab of your Return ACH Report workbook. </>}
        <label className="btn s" style={{ marginLeft: 6 }}>{names ? 'Update from workbook' : 'Load from workbook'}<input type="file" accept=".xlsx" hidden onChange={(e) => e.target.files[0] && readNames(e.target.files[0])} /></label></div>
      {err && <div className="msg err" style={{ marginTop: 10 }}>{err}</div>}
    </div>

    {(remit || rets) && <>
      <div className="grid g6">
        <div className="card kpi"><div className="l">Returned</div><div className="v">{money(-sum((r) => r.amount < 0))}</div><div className="s">{all.filter((r) => r.amount < 0).length} items</div></div>
        <div className="card kpi"><div className="l">Payments to post</div><div className="v">{money(sum((r) => r.amount > 0))}</div><div className="s">{all.filter((r) => r.amount > 0).length} debits</div></div>
        <div className="card kpi"><div className="l">Net to post</div><div className="v">{money(sum(() => true))}</div><div className="s">{all.length} import rows</div></div>
        {Object.entries(byCode).sort().map(([c, v]) => <div key={c} className="card kpi"><div className="l">{c}</div><div className="v">{money(v.t)}</div><div className="s">{v.n} returned</div></div>)}
      </div>

      {(flags.length > 0 || unnamed.length > 0) && <div className="card"><h3>Check before sending</h3><ul className="small">
        {flags.map((r, i) => <li key={i}>{money(Math.abs(r.amount))} {r.kind}: {r.flag}.</li>)}
        {unnamed.slice(0, 20).map((r, i) => <li key={'u' + i}>{r.id}: not in the deal-name list, so the name came from the bank report ("{r.name}"). Add it to Deals Names &amp; Codes.</li>)}
        {unnamed.length > 20 && <li>…and {unnamed.length - 20} more not in the deal-name list.</li>}</ul></div>}

      <div className="card" style={{ overflowX: 'auto' }}>
        <div className="row"><h3>Bounce email ({email.length})</h3><span className="sp" />
          <button className="btn" onClick={copyEmail} disabled={!email.length}>Copy table for email</button>
          <ExcelButton name={`Bounce email ${importDate}`} sheets={emailSheet} /></div>
        {mail && <div className={`msg ${mail.busy ? '' : mail.sent || mail.already || mail.queued ? 'ok' : 'err'}`} style={{ marginTop: 6 }}>
          {mail.busy ? 'Saving the bounce report…'
            : mail.queued ? <>Bounce report saved. {mail.late ? 'It\'s past ' + mail.at + ', so it goes out within 10 minutes' : 'It goes out at ' + mail.at} to the bounce list, with each underwriter getting only their own deals.</>
            : mail.sent ? <>Bounce report emailed to {mail.to.join(', ')}.{mail.failed?.length > 0 && <> Not sent to {mail.failed.join('; ')}.</>}</>
            : mail.already ? <>This report's bounce email already went out {when(mail.at)} to {(mail.to || []).join(', ')}.</>
            : <>Bounce report not emailed: {mail.why}</>}
          {!mail.busy && email.length > 0 && <button className="btn s" style={{ marginLeft: 8 }} onClick={() => send(true)}>{mail.queued ? 'Send now' : 'Send again'}{Object.values(notes).some(Boolean) ? ' with notes' : ''}</button>}</div>}
        {copied && <div className="msg ok">{copied}</div>}
        <p className="small">Loading the Return Item report schedules the bounce email for the bounce time (8:30 by default, ACH settings): the full list to the bounce report list, and each underwriter only their deals, once per report. Type notes in the last column (e.g. "Paused on 12/10"); they're included when you copy, export or click Send again.</p>
        <table className="tight"><thead><tr><th>Return date</th><th>ID number</th><th>Deal name</th><th>Funder</th><th className="num">Amount</th><th>Effective</th><th>Return code</th><th>Account</th><th>Company</th><th>Debit type</th><th>Notes</th></tr></thead><tbody>
          {email.map((r, i) => <tr key={keyOf(r, i)} style={r.flag ? { background: "var(--warnbg)" } : undefined}><td className="nw">{us(r.returnDate)}</td><td className="nw mono">{r.id}</td><td>{r.name}</td><td className="small">{r.funder}</td><td className="num">{money(r.amount)}</td><td className="nw">{us(r.effective)}</td>
            <td className="small" style={{ background: codeColor(r.code) }}>{r.code}</td><td className="mono nw">{r.account}</td><td className="small">{r.company}</td><td className="small">{r.debitType}</td>
            <td><input value={notes[keyOf(r, i)] || ''} onChange={(e) => setNotes({ ...notes, [keyOf(r, i)]: e.target.value })} style={{ minWidth: 180 }} /></td></tr>)}
          {!email.length && <tr><td colSpan={11} className="empty">{rets ? 'No returns in this report.' : 'Load the Return Item Report to build the bounce email.'}</td></tr>}
        </tbody></table>
      </div>

      <div className="card">
        <div className="row"><h3>Debit import for the servicing system</h3><span className="sp" />
          <button className="btn p" disabled={!all.length} onClick={() => save(new Blob([importCsv(all)], { type: 'text/csv' }), `Debit Import ${importDate}-BU.csv`)}>Download Debit Import CSV</button></div>
        <p className="small">Bounces first (negative, with the return code and payment date), then payments, in the same columns as your current Debit Import file.</p>
        {effDates.length > 1 && <div className="small" style={{ margin: '8px 0' }}><b>Payments to include, by effective date:</b>{' '}
          {effDates.map(([d, n]) => <label key={d} style={{ marginRight: 12 }}><input type="checkbox" checked={dates.includes(d)} onChange={(e) => setPayDates(e.target.checked ? [...dates, d] : dates.filter((x) => x !== d))} /> {us(d)} ({n})</label>)}
          <span className="small">Earlier dates are usually same-day debits already posted.</span></div>}
        <details style={{ marginTop: 8 }}><summary className="small"><b>Add lines by hand</b> ({man.rows.length}): same-day debits not on the report, placeholders</summary>
          <p className="small">One line each, in the import's columns: <span className="mono">collector,Date,merchant_number,merchant_name,amount,description</span>. You can paste rows copied from Excel.</p>
          <textarea rows={4} style={{ width: '100%' }} value={manual} onChange={(e) => setManual(e.target.value)} placeholder={'ACH1,12/14/2026,3562,Example Deal LLC,$180.00,ACH-BU FantFnd\nACH1,12/14/2026,3322,Example Deal LLC,-$3500.00,BOUNCE PLACEHOLDER - TBC BY BU'} />
          {man.bad.length > 0 && <div className="msg err">Line{man.bad.length > 1 ? 's' : ''} {man.bad.join(', ')} couldn't be read: check the date (mm/dd/yyyy) and amount.</div>}</details>
      </div>

      {remit && <div className="card"><h3>Return window</h3>
        <p className="small">The bank can return a debit for about two banking days after it settles (consumer-account and "not authorized" codes such as R05, R10 and R29 can come later). These debits are presumed cleared if no return shows up by:</p>
        <table className="tight"><thead><tr><th>Effective</th><th className="num">Debits</th><th className="num">Amount</th><th>Presumed cleared after</th></tr></thead><tbody>
          {effDates.map(([d, n]) => <tr key={d}><td>{us(d)}</td><td className="num">{n}</td><td className="num">{money(remit.items.filter((x) => x.effective === d).reduce((s, x) => s + x.amount, 0))}</td><td>{us(bizAdd(d, 2))} return report</td></tr>)}
        </tbody></table></div>}
    </>}
  </div>);
}

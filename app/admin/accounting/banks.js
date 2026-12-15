'use client';
import { useState } from 'react';
import { abaOk } from '@/lib/ach.mjs';
import { importBankAccounts } from './actions';
import { ExcelButton } from './client';

// Reads an Excel/CSV of bank accounts in the browser, checks each row, then saves the good ones.
const COLS = { dealId: /deal\s*id/i, holder: /holder|name on/i, bank: /^bank(\s*name)?$/i, routing: /routing|aba/i, account: /^account(\s*(number|#|no\.?))?$/i, type: /type/i };
export function BankAccountImport() {
  const [rows, setRows] = useState(null), [msg, setMsg] = useState(null), [busy, setBusy] = useState(false);
  const read = async (f) => {
    setMsg(null);
    let aoa;
    if (/\.xlsx$/i.test(f.name)) { const { readSheet } = await import('read-excel-file/universal-single-thread'); aoa = await readSheet(f); }
    else aoa = (await f.text()).split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split(/,|\t/).map((c) => c.replace(/^"|"$/g, '').trim()));
    const h = (aoa[0] || []).map((v) => String(v ?? ''));
    const idx = Object.fromEntries(Object.entries(COLS).map(([k, re]) => [k, h.findIndex((v) => re.test(v.trim()))]));
    if (idx.dealId < 0 || idx.routing < 0 || idx.account < 0) return setMsg({ err: 'The first row needs headers: Deal ID, Holder, Bank, Routing, Account, Type.' });
    setRows(aoa.slice(1).filter((r) => r.some((v) => v != null && String(v).trim())).map((r) => {
      const o = Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, i >= 0 ? String(r[i] ?? '').trim() : '']));
      o.routing = o.routing.replace(/\D/g, '').padStart(9, '0');
      o.check = !o.dealId ? 'No Deal ID' : !abaOk(o.routing) ? 'Bad routing number' : !/^[0-9A-Za-z-]{2,17}$/.test(o.account.replace(/\s/g, '')) ? 'Bad account number' : '';
      return o;
    }));
  };
  const good = (rows || []).filter((r) => !r.check);
  const post = async () => { setBusy(true); const r = await importBankAccounts(good.map(({ check, ...x }) => x)); setBusy(false); setMsg(r); if (!r.error) setRows(null); };
  const template = [{ sheet: 'Bank accounts', data: [['Deal ID', 'Holder', 'Bank', 'Routing', 'Account', 'Type'].map((v) => ({ value: v, fontWeight: 'bold' })), ['LOC-1001', 'Example LLC', 'Example Bank', '021000021', '123456789', 'Checking'].map((v) => ({ value: v }))] }];
  return (<div className="card">
    <div className="row"><h3>Import bank accounts</h3><span className="sp" /><ExcelButton name="Bank account template" sheets={template} label="Get template" /></div>
    <p className="small">Excel or CSV with columns <b>Deal ID, Holder, Bank, Routing, Account, Type</b>. It replaces each deal's current bank account. Voided checks are uploaded on each deal's page.</p>
    <input type="file" accept=".xlsx,.csv,.txt" onChange={(e) => e.target.files[0] && read(e.target.files[0])} />
    {msg?.err && <div className="msg err">{msg.err}</div>}{msg?.error && <div className="msg err">{msg.error}</div>}
    {msg?.ok && <div className="msg ok">{msg.ok}{msg.bad?.length ? ` Skipped: ${msg.bad.join('; ')}` : ''}</div>}
    {rows && <>
      <table className="tight" style={{ marginTop: 10 }}><thead><tr><th>Deal ID</th><th>Holder</th><th>Bank</th><th>Routing</th><th>Account</th><th>Type</th><th>Check</th></tr></thead><tbody>
        {rows.map((r, i) => <tr key={i}><td className="mono">{r.dealId}</td><td>{r.holder}</td><td>{r.bank}</td><td className="mono">{r.routing}</td><td className="mono">••{r.account.slice(-4)}</td><td>{r.type || 'Checking'}</td>
          <td>{r.check ? <span className="tag bad">{r.check}</span> : <span className="tag ok">OK</span>}</td></tr>)}</tbody></table>
      <button className="btn p" style={{ marginTop: 10 }} disabled={busy || !good.length} onClick={post}>{busy ? 'Saving…' : `Save ${good.length} bank account${good.length === 1 ? '' : 's'}`}</button></>}
  </div>);
}

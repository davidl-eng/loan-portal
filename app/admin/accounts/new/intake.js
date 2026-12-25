'use client';
import { useState, useEffect, useRef } from 'react';
import AccountFields from '../../account-fields';
import { mapApplication, pairsFromRows, stateOf } from '@/lib/appparse.mjs';
import { contractTerms, isContract } from '@/lib/contractparse.mjs';
import { pdfLines } from '@/lib/pdftext';
import { isStatement, readStatement, averageRevenue } from '@/lib/stmtparse.mjs';
import { readCheck } from '@/lib/checkparse.mjs';
import { abaOk } from '@/lib/ach.mjs';
import { supabaseBrowser } from '@/lib/supabase/client';
import { money } from '@/lib/fmt';
import { isClear, findClearEntities, normEntity } from '@/lib/bgparse.mjs';

const LABELS = { legal_name: 'Legal name', dba: 'DBA', ein: 'Tax ID (EIN)', entity_type: 'Entity type', industry: 'Industry', start_date: 'Business started', address: 'Address', city: 'City', state: 'State', zip: 'ZIP',
  website: 'Website', email: 'Business email', phone: 'Business phone', cell: 'Cell', monthly_revenue: 'Monthly revenue', annual_revenue: 'Annual revenue', requested: 'Amount requested' };
const pct = (x) => (x * 100).toFixed(2).replace(/\.00$/, '') + '%';
const r0 = (lines) => { const t = lines.join(' '); return /purchase price|purchased amount/i.test(t) && !/line of credit|draw request|additional (?:future )?receipts/i.test(t); };
const BIZ = ['name', 'legalName', 'dba', 'ein', 'email', 'phone', 'cell', 'contact'];

// What the contract filled, in words, for the green box. Bank numbers are shown masked.
function termsFound(r) {
  const t = r.terms, out = [];
  if (t.mode) out.push(['Documents', t.mode === 'mca' ? 'MCA (purchase agreement)' : 'Loan']);
  if (t.limit != null) out.push(['Credit line', money(t.limit)]);
  if (t.payFreq) out.push(['Payments', t.payFreq === 'daily' ? 'Daily' : 'Weekly']);
  if (t.defTerm) out.push(['Term', `${t.defTerm} payments`]);
  if (t.factor) out.push(['Factor rate', t.factor.toFixed(4)]);
  if (t.defRate != null) out.push(['Annual rate', pct(t.defRate)]);
  if (t.drawFeePct != null) out.push(['Draw fee', pct(t.drawFeePct)]);
  if (t.origPct != null) out.push(['Origination fee', pct(t.origPct)]);
  if (t.nsfFee != null) out.push(['Returned payment fee', money(t.nsfFee)]);
  if (t.epd != null) out.push(['Early payoff discount', pct(t.epd)]);
  for (const k of ['legalName', 'dba', 'ein', 'phone', 'cell', 'email', 'contact']) if (t[k]) out.push([{ legalName: 'Legal name', dba: 'DBA', ein: 'EIN', phone: 'Business phone', cell: 'Contact phone', email: 'Email', contact: 'Contact' }[k], t[k]]);
  if (r.draw) out.push(['First draw', `${money(r.draw.amount)} on ${r.draw.date}`]);
  if (r.bank) out.push(['Bank account', `${r.bank.bank || 'bank'} ••${r.bank.account.slice(-4)}`]);
  return out;
}

// New account: drop the application and/or the signed contract (PDF). Everything is read on this computer; the PDFs are stored on the deal.
export default function IntakeForm({ brands, action, mcaAction, canBank, canSsn = false, initialDocs = 'loan', agreements = [] }) {
  const [a, setA] = useState({}), [ver, setVer] = useState(0), [msgs, setMsgs] = useState([]), [busy, setBusy] = useState(false), [docs, setDocs] = useState([]);
  const [draw, setDraw] = useState(null), [bank, setBank] = useState(null), [kind, setKind] = useState(initialDocs);
  const [bg, setBg] = useState([]), [off, setOff] = useState({}), [source, setSource] = useState(null), [pv, setPv] = useState(null), [miss, setMiss] = useState([]), formRef = useRef(null);
  // bank statements: month and total deposits of each; their average fills the monthly revenue box
  const [stmts, setStmts] = useState([]), [rev, setRev] = useState(null), [bankVer, setBankVer] = useState(0), [skipBank, setSkipBank] = useState(false), [chk, setChk] = useState(null);
  const avg = averageRevenue(stmts);
  const useAvg = (list) => { const r = averageRevenue(list); setRev((p) => ({ v: r ? r.average : '', k: (p?.k || 0) + 1 })); setTimeout(check, 50); };
  // what the contract still needs: checked on every change; empty boxes it needs get a red border
  const check = () => { const f = formRef.current; if (!f) return; const v = (k) => String(f.elements[k]?.value || '').trim(); const out = [];
    const need = [['legal_name', 'Legal business name'], ['address', 'Business address'], ['city', 'City'], ['state', 'State'], ['zip', 'ZIP'], ['ein', 'EIN'], ['entity_type', 'Entity type'],
      ['o1_name', 'Owner 1 name'], ['o1_address', 'Owner 1 home address'], ['o1_email', 'Owner 1 email (to sign in the portal)'], ...(canSsn ? [['o1_ssn', 'Owner 1 SSN']] : []),
      ...(v('o2_name') ? [['o2_address', 'Owner 2 home address'], ['o2_email', 'Owner 2 email'], ...(canSsn ? [['o2_ssn', 'Owner 2 SSN']] : [])] : []),
      ...(kind === 'advance' ? [['amount', 'Purchase price'], ['factor', 'Factor'], ['pay_amount', 'Remittance'], ['funded', 'Funded date'], ['monthly_revenue', 'Monthly revenue (for the specified % and disclosure)']]
        : [['limit', 'Credit line'], ['rate', 'Rate'], ['term', 'Term']])];
    for (const [k, l] of need) { const el = f.elements[k]; const empty = !v(k) && !(k === 'legal_name' && v('name')); if (el?.classList) el.classList.toggle('miss', empty && src === 'portal'); if (empty) out.push(l); }
    if (canBank && !skipBank) { const rt = v('bank_routing').replace(/\D/g, ''), ac = v('bank_account');
      for (const [k, bad] of [['bank_routing', !abaOk(rt)], ['bank_account', !ac]]) f.elements[k]?.classList.toggle('miss', bad && src === 'portal');
      if (!abaOk(rt) || !ac) out.push(rt && !abaOk(rt) ? 'Bank account: that routing number isn\'t valid' : 'Bank account (routing and account number): fill it in, drop a voided check, or tick "Skip, leave blank"'); }
    if (!canBank) out.push('Bank account: only owner or accounting can enter it; they add it on the deal, then remake the contract');
    setMiss(out); };   // null = not chosen: a dropped signed contract means 'signed'
  const src = source || (docs.some((d) => d.kind === 'agreement') ? 'signed' : 'portal');
  // the agreement to make: the brand's own form, else counsel's loan or MCA line of credit (a one-time MCA uses Orange's until Trueline has its own)
  const [brand, setBrand] = useState(null), br = brand || a.brand || 'trueline', has = (k) => agreements.some(([x]) => x === k);
  const defKind = has(br) ? br : kind === 'mca' && has('mca') ? 'mca' : kind === 'loan' && has('loan') ? 'loan' : kind === 'advance' && has('orange') ? 'orange' : agreements[0]?.[0];
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);   // businesses read from background reports; ones unticked
  // the deal's own business is not its own guarantor: its filing gives the state of organization instead
  // the deal's own business, with or without "LLC"/"Inc" ("Elite Towing" on the application is "ELITE TOWING LLC" on file)
  const core = (n) => normEntity(n).replace(/\s+(LLC|INC|CORP|CO|LTD|PLLC|LLP|LP|PC|COMPANY|LIMITED LIABILITY COMPANY)$/, '');
  const own = new Set([a.legalName, a.name, a.dba].filter(Boolean).map(core));
  const ownFiling = bg.find((e) => own.has(core(e.name))), ents = bg.filter((e) => !own.has(core(e.name)));
  // the state filing gives the exact legal name ("Elite Towing" on the application, "ELITE TOWING LLC" on file): use it for the contract
  useEffect(() => { if (!ownFiling || !a.legalName) return; const fil = ownFiling.name.replace(/\b([A-Z])([A-Z']*)\b/g, (w, f, r) => (/^(LLC|INC|LLP|LP|PLLC|PC|CO|CORP|DBA)$/.test(w) ? w : f + r.toLowerCase()));
    if (fil.length > a.legalName.length && fil.toLowerCase().startsWith(a.legalName.toLowerCase().replace(/[.,]+$/, ''))) { setA((x) => ({ ...x, legalName: fil })); setVer((v) => v + 1); } }, [ownFiling?.name, a.legalName]);
  const picked = ents.filter((e) => !off[e.name]).map(({ name, status, state, type }) => ({ name, status, state, type }));
  async function takeAll(list) {
    const files = [...(list || [])]; if (!files.length) return;
    setBusy(true);
    let cur = a, sts = stmts;
    for (const file of files) {
      const out = [], r = await take(file, cur, out);
      cur = r.next; setA(cur); setVer((v) => v + 1); setMsgs((m) => [...m, ...out]); // fill the form first, then save the PDF
      if (r.ents) setBg((b) => [...b, ...r.ents.filter((e) => !b.some((x) => x.name === e.name))]);
      if (r.stmt) { sts = [...sts, r.stmt]; setStmts(sts); }
      if (r.docs && r.docs !== kind && !(kind === 'advance' && r.docs === 'mca')) setKind(r.docs);
      if (r.kind) {
        const path = `intake/${crypto.randomUUID()}.pdf`;
        const up = await supabaseBrowser().storage.from('deal-docs').upload(path, file, { contentType: 'application/pdf' });
        if (up.error) setMsgs((m) => [...m, { err: `${file.name} could not be saved to the deal: ${up.error.message}` }]);
        else setDocs((d) => [...d, { path, name: file.name, kind: r.kind }]);
      }
    }
    if (sts !== stmts) useAvg(sts);
    if (cur !== a && rev) setTimeout(() => setRev((p) => p && { ...p, k: p.k + 1 }), 0);
    setBusy(false);
  }
  async function take(file, cur, out) {
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) { out.push({ err: `${file.name}: drop it as a PDF. Photos and scans can be attached to the deal afterwards, but they can't be read yet.` }); return { next: cur }; }
    if (file.size > 25 * 1024 * 1024) { out.push({ err: `${file.name} is over 25 MB.` }); return { next: cur }; }
    try {
      const { lines, rows, fields } = await pdfLines(file);
      if (isClear(lines)) {   // a CLEAR background report: only the owner's other businesses are taken, nothing else
        const all = await pdfLines(file, undefined, 80), found = findClearEntities(all.lines, []);
        out.push({ ok: `Background report ${file.name}: ${found.length} business${found.length === 1 ? '' : 'es'} tied to the owner. Other than the deal's own business, they're listed below as cross-collateral entities. Nothing else is copied from the report.`, found: found.map((e) => [e.name, e.state, e.status].filter(Boolean).join(', ').toLowerCase().replace(/^./, (c) => c.toUpperCase())) });
        return { next: cur, kind: 'background', ents: found };
      }
      const contract = isContract(lines.join('\n'));
      if (!contract && isStatement(lines.join('\n'))) {
        const st = readStatement(lines, file.name);
        if (!st) { out.push({ err: `${file.name} looks like a bank statement, but its total deposits couldn't be found. Type the monthly revenue in.` }); return { next: cur, kind: 'bank_statement' }; }
        const mtd = /\bmtd\b|month.?to.?date/i.test(file.name);
        out.push({ ok: `Bank statement ${file.name}: ${st.month && !st.month.startsWith('?') ? new Date(st.month + '-15').toLocaleString('en-US', { month: 'long', year: 'numeric' }) : 'month not found'}, deposits ${money(st.deposits)} ("${st.label}")${mtd ? '. Month-to-date, so it\'s left out of the average' : ''}.`, found: [] });
        return { next: cur, kind: 'bank_statement', stmt: { ...st, file: file.name, mtd, id: crypto.randomUUID() } };
      }
      let next = cur, found = [], appDocs = null;
      if (contract) {
        const r = contractTerms(lines), t = r.terms;
        next = { ...cur };
        for (const [k, v] of Object.entries(t)) if (BIZ.includes(k) ? !cur[k] : true) next[k] = v; // terms win; names fill blanks only
        if (!next.name && (t.dba || t.legalName)) next.name = t.dba || t.legalName;
        if (t.mode === 'mca' && t.payAmt) { next.amount = t.limit; if (t.funded) next.funded = t.funded; }
        if (r.draw) setDraw(r.draw);
        if (r.bank) setBank(r.bank);
        found = termsFound(r);
        out.push(found.length ? { ok: `Contract ${file.name}: filled ${found.length} item${found.length === 1 ? '' : 's'}${fields ? ' (fillable form)' : ''}. Check them against the signed copy.`, found: found.map(([k, v]) => `${k}: ${v}`), notes: r.notes }
          : { err: `${file.name} looks like an agreement, but its terms are blank or couldn't be read. If it's a scan, type the terms in.` });
      } else {
        const r = mapApplication(pairsFromRows(rows)), f = r.fields, o = r.owners;
        if (f.product === 'mca') appDocs = 'advance';   // "Loan Type: Merchant Cash Advance": a regular MCA
        const app = { name: f.dba || f.legal_name, legalName: f.legal_name, dba: f.dba, ein: f.ein, entityType: f.entity_type, industry: f.industry, startDate: f.start_date, address: f.address, city: f.city, state: f.state, zip: f.zip, orgState: f.org_state,
          website: f.website, monthlyRevenue: f.monthly_revenue ?? (f.annual_revenue ? Math.round(f.annual_revenue / 12) : undefined), requested: f.requested,
          email: f.email || o[0]?.email, phone: f.phone, cell: o[0]?.cell || f.cell, contact: o[0]?.name, owners: o.length ? o : undefined };
        next = { ...cur };
        for (const [k, v] of Object.entries(app)) if (v != null && v !== '' && (cur[k] == null || cur[k] === '')) next[k] = v; // never overwrite what's there
        if (next.limit == null && f.requested) next.limit = f.requested;
        const n = r.found.length;
        out.push(n ? { ok: `Application ${file.name}: filled ${n} field${n === 1 ? '' : 's'}${fields ? ' (fillable form)' : ''}. Check them against the PDF.`, found: r.found.map((x) => `${LABELS[x.key] || x.key.replace(/^owner(\d)_/, 'Owner $1 ').replace(/_/g, ' ')}: ${x.value}`) }
          : { err: `Nothing could be read from ${file.name}. If it's a scan or photo, its text isn't readable yet; type the details in. It will still be saved on the deal.` });
      }
      return { next, kind: contract ? 'agreement' : 'application', docs: contract ? (r0(lines) ? 'advance' : next.mode) : appDocs };
    } catch (e) { out.push({ err: `Could not read ${file.name}: ${e.message || e}` }); return { next: cur }; }
  }
  useEffect(() => { const t = setTimeout(check, 50); return () => clearTimeout(t); }, [ver, kind, bank, src, skipBank, bankVer]);
  return (<>
    <div className="card" style={{ marginTop: 16, maxWidth: 760, borderStyle: 'dashed', textAlign: 'center' }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); takeAll(e.dataTransfer.files); }}>
      <b>Drop the application, background report, bank statements and signed contract here</b> <span className="sub">(PDFs, together or one at a time)</span>, or <label className="btn s" style={{ margin: '0 4px' }}>choose files<input type="file" multiple accept="application/pdf,.pdf" style={{ display: 'none' }} onChange={(e) => { takeAll(e.target.files); e.target.value = ''; }} /></label>
      <div className="sub small" style={{ marginTop: 4 }}>{busy ? 'Reading…' : 'The application fills the business and owners; a CLEAR background report adds the owner\'s other businesses as cross-collateral entities; the contract fills the terms. Owners\' SSNs are kept apart and only owner, accounting and underwriting see them; dates of birth are never copied. Both PDFs are saved on the deal.'}</div>
      {msgs.map((m, i) => m.err ? <div key={i} className="msg err" style={{ marginTop: 8, textAlign: 'left' }}>{m.err}</div>
        : <div key={i} className="msg ok" style={{ marginTop: 8, textAlign: 'left' }}>{m.ok}<div className="small" style={{ marginTop: 4 }}>{m.found.join(' · ')}</div>
          {m.notes?.map((x, j) => <div key={j} className="small" style={{ marginTop: 4 }}>⚠ {x}</div>)}</div>)}
    </div>
    {ents.length > 0 && <div className="card" style={{ marginTop: 16, maxWidth: 760 }}><h3 style={{ marginTop: 0 }}>Cross-collateral entities from the background report</h3>
      <div className="sub small">Ticked ones are saved on the deal and fill the contract's Entity Guarantor lines. You can change them on the deal's contract step.</div>
      {ents.map((e) => <label key={e.name} className="small" style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, fontWeight: 400 }}>
        <input type="checkbox" style={{ width: 'auto' }} checked={!off[e.name]} onChange={(x) => setOff((o) => ({ ...o, [e.name]: !x.target.checked }))} />
        <b>{e.name}</b><span className="sub">{[e.state, e.type, e.status].filter(Boolean).map((v) => ' · ' + v.toLowerCase()).join('')}</span></label>)}</div>}
    <form ref={formRef} action={kind === 'advance' ? mcaAction : action} className="card" style={{ marginTop: 16, maxWidth: 760 }} onChange={(e) => { const t = e.target, f = formRef.current; if (t.name === 'brand') setBrand(t.value); setTimeout(check, 0);
        // signers follow the owner boxes (filled from the application or typed) until someone edits the signer box itself
        if (/^c_s[12]_(name|title|email)$/.test(t.name)) t.dataset.edited = '1';
        const m = t.name.match(/^o([12])_(name|email)$/); if (m && f) { const sn = f.elements[`c_s${m[1]}_${m[2]}`], st = f.elements[`c_s${m[1]}_title`];
          if (sn && !sn.dataset.edited) sn.value = t.value; if (m[2] === 'name' && st && !st.dataset.edited) st.value = t.value ? 'Owner' : ''; } }}>
      <input type="hidden" name="cross_entities" value={JSON.stringify(picked)} /><input type="hidden" name="contract_source" value={src} />
      {(a.orgState || ownFiling?.state) && <input type="hidden" name="org_state" value={a.orgState || stateOf(ownFiling.state) || ownFiling.state} />}
      {docs.map((d) => <span key={d.path}><input type="hidden" name="doc_path" value={d.path} /><input type="hidden" name="doc_name" value={d.name} /><input type="hidden" name="doc_kind" value={d.kind} /></span>)}
      <AccountFields key={ver} a={a} brands={brands} docs={kind} onDocs={setKind} ssn={{ can: canSsn }} revenue={stmts.length ? rev : null} />
      {stmts.length > 0 && <div style={{ marginTop: 14 }}><h3 style={{ margin: '0 0 4px' }}>Bank statements</h3>
        <table className="tight"><thead><tr><th>Month</th><th>File</th><th className="num">Deposits</th><th>In the average</th><th></th></tr></thead><tbody>
          {stmts.map((s) => <tr key={s.id}><td className="nw">{s.month && !s.month.startsWith('?') ? new Date(s.month + '-15').toLocaleString('en-US', { month: 'short', year: 'numeric' }) : '—'}</td><td className="small">{s.file}</td><td className="num">{money(s.deposits)}</td>
            <td><label className="small" style={{ fontWeight: 400 }}><input type="checkbox" style={{ width: 'auto', marginRight: 4 }} checked={!s.mtd} onChange={(e) => { const l = stmts.map((x) => x.id === s.id ? { ...x, mtd: !e.target.checked } : x); setStmts(l); useAvg(l); }} />{s.mtd ? 'left out (month-to-date)' : 'yes'}</label></td>
            <td><button type="button" className="btn s" onClick={() => { const l = stmts.filter((x) => x.id !== s.id); setStmts(l); useAvg(l); setDocs((d) => d.filter((x) => x.name !== s.file || x.kind !== 'bank_statement')); }}>Remove</button></td></tr>)}
        </tbody></table>
        <div className="small" style={{ marginTop: 6 }}>{avg ? <>Average monthly revenue: <b>{money(avg.average)}</b> over {avg.months} month{avg.months === 1 ? '' : 's'} (accounts in the same month are added together). It's in the Monthly revenue box above and goes on the contract's specified percentage and disclosure. You can change the box.</> : 'No full months to average yet.'}</div></div>}
      <h3 style={{ marginTop: 18 }}>Bank account (for the ACH debits)</h3>
      {canBank ? <>{!skipBank && <><div className="grid g6" key={bankVer} style={{ gap: 8 }}>
          <div><label>Account holder</label><input name="bank_holder" defaultValue={bank?.holder || ''} placeholder="Business name on the account" /></div>
          <div><label>Bank</label><input name="bank_name" defaultValue={bank?.bank || ''} /></div>
          <div><label>Type</label><select name="bank_type" defaultValue={bank?.type || 'checking'}><option value="checking">Checking</option><option value="savings">Savings</option></select></div>
          <div><label>Routing number</label><input name="bank_routing" inputMode="numeric" maxLength={9} defaultValue={bank?.routing || ''} /></div>
          <div><label>Account number</label><input name="bank_account" inputMode="numeric" maxLength={17} defaultValue={bank?.account || ''} autoComplete="off" /></div>
          <div><label>Voided check</label><label className="btn s" style={{ display: 'inline-block' }}>{chk?.name ? 'Replace' : 'Drop or choose'}<input type="file" accept="application/pdf,.pdf,image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={async (e) => {
            const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
            if (file.size > 10 * 1024 * 1024) { setChk({ err: `${file.name} is over 10 MB.` }); return; }
            setChk({ busy: true, name: file.name });
            let note = 'Saved on the deal. It\'s a photo, so type the numbers in from it.';
            if (/pdf$/i.test(file.type) || /\.pdf$/i.test(file.name)) { try { const { lines } = await pdfLines(file, undefined, 2); const c = readCheck(lines);
              if (c?.routing && c.account) { setBank((b) => ({ ...(b || {}), holder: b?.holder || a.legalName || a.name || '', bank: c.bank || b?.bank || '', routing: c.routing, account: c.account, type: b?.type || 'checking' })); setBankVer((n) => n + 1); note = `Read routing ${c.routing} and account ••${c.account.slice(-4)} from the check. Check them against it.`; }
              else note = 'Saved on the deal, but the numbers couldn\'t be read from it (likely a scan). Type them in.'; } catch { note = 'Saved on the deal, but it couldn\'t be read. Type the numbers in.'; } }
            const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z]/g, '').slice(0, 4) || 'pdf', path = `intake/${crypto.randomUUID()}.${ext}`;
            const up = await supabaseBrowser().storage.from('voided-checks').upload(path, file, { contentType: file.type || 'application/pdf' });
            if (up.error) { setChk({ err: `${file.name} could not be saved on the deal (${up.error.message}). ${note}` }); return; }
            setChk({ path, name: file.name, note }); }} /></label>
            {chk?.path && <input type="hidden" name="check_path" value={chk.path} />}</div>
        </div>
        <input type="hidden" name="save_bank" value="1" />
        {chk && <div className={'small ' + (chk.err ? 'msg err' : 'sub')} style={{ marginTop: 6 }}>{chk.busy ? `Reading ${chk.name}…` : chk.err || `${chk.name}: ${chk.note}`}</div>}
        {bank?.routing && !chk && <div className="sub small" style={{ marginTop: 6 }}>Filled from the contract. Check it.</div>}</>}
        <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 8 }}><input type="checkbox" name="bank_skip" checked={skipBank} onChange={(e) => setSkipBank(e.target.checked)} style={{ width: 'auto', marginRight: 6 }} />
          Skip, leave blank. The contract prints the bank lines blank; add the account on the deal later and remake the contract.</label></>
        : <div className="sub small">Only owner or accounting logins can enter bank accounts. They add it on the deal (Bank account & voided check), then remake the contract.{bank ? ` The contract has an account ending ${bank.account.slice(-4)}.` : ''}</div>}
      {draw && kind !== 'advance' && <><h3 style={{ marginTop: 18 }}>Also from the contract</h3>
        {draw && kind !== 'advance' && <label className="small" style={{ display: 'block', fontWeight: 400 }}><input type="checkbox" name="first_draw" defaultChecked style={{ width: 'auto', marginRight: 6 }} />
          Record the first draw: {money(draw.amount)} funded {draw.date}{draw.term ? `, ${draw.term} payments` : ''}{draw.payAmt ? ` of ${money(draw.payAmt)}` : ''}. It uses the rate, term and fee above.
          <input type="hidden" name="draw_amount" value={draw.amount} /><input type="hidden" name="draw_date" value={draw.date} /></label>}
        {draw?.payAmt && <div className="sub small" style={{ marginLeft: 22 }}>Check the first payment on the deal page matches the contract's {money(draw.payAmt)}{draw.firstPay ? ` on ${draw.firstPay}` : ''}.</div>}
      </>}
      <h3 style={{ marginTop: 18 }}>Contract</h3>
      <label className="small" style={{ display: 'block', fontWeight: 400 }}><input type="radio" name="src_pick" checked={src === 'signed'} onChange={() => setSource('signed')} style={{ width: 'auto', marginRight: 6 }} />
        <b>Upload the signed contract</b> (signed through DocuSign or the docs desk). It's kept on the deal and fills the terms.</label>
      {src === 'signed' && <div style={{ margin: '6px 0 4px', paddingLeft: 22 }}>
        {docs.filter((d) => d.kind === 'agreement').map((d) => <div key={d.path} className="small">✓ {d.name}</div>)}
        <label className="btn s">{docs.some((d) => d.kind === 'agreement') ? 'Add another signed file' : 'Choose the signed contract'}<input type="file" multiple accept="application/pdf,.pdf" style={{ display: 'none' }} onChange={(e) => { takeAll(e.target.files); e.target.value = ''; }} /></label>
        {busy && <span className="sub small" style={{ marginLeft: 8 }}>Reading…</span>}</div>}
      <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 6 }}><input type="radio" name="src_pick" checked={src === 'portal'} onChange={() => setSource('portal')} style={{ width: 'auto', marginRight: 6 }} />
        <b>Generate a new contract</b> from this form: pick the agreement, preview it, then create the deal.</label>
      {src === 'portal' && <div style={{ marginTop: 10, paddingLeft: 22 }}>
        <div className="grid g2" style={{ gap: 10 }}>
          <div><label>Agreement</label><select name="c_kind" key={defKind} defaultValue={defKind}>{agreements.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div><label>Agreement date</label><input type="date" name="c_date" defaultValue={today} /></div>
        </div>
        <div className="sub small" style={{ margin: '8px 0 4px' }}>Who signs: filled from the application's owners. Change them if someone else signs.</div>
        {[1, 2].map((i) => { const o = (a.owners || [])[i - 1] || {}; return <div key={`${i}-${ver}`} className="grid g6" style={{ gap: 8, marginTop: 4 }}>
          <div><label>Signer {i}{i === 2 ? ' (optional)' : ''}</label><input name={`c_s${i}_name`} defaultValue={o.name || ''} placeholder={`Owner ${i}'s name`} /></div>
          <div><label>Title</label><input name={`c_s${i}_title`} defaultValue={o.name ? 'Owner' : ''} placeholder="Owner" /></div>
          <div><label>Email</label><input name={`c_s${i}_email`} type="email" defaultValue={o.email || ''} placeholder={`Owner ${i}'s email`} /></div></div>; })}
        <label className="small" style={{ display: 'block', fontWeight: 400, marginTop: 10 }}><input type="checkbox" name="c_send" style={{ width: 'auto', marginRight: 6 }} />
          Send it to the client to sign right away (they get an email and sign in their portal). Leave unticked to check the draft on the deal page first.</label>
        {miss.length > 0 && <div className="msg err" style={{ marginTop: 10 }}><b>Missing for the contract</b> (the boxes are outlined in red above). You can still create the deal; these print blank and are listed on the draft:
          <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>{miss.map((m) => <li key={m}>{m}</li>)}</ul></div>}
        {!miss.length && <div className="note small" style={{ marginTop: 10 }}>✓ Everything the contract needs is filled in.</div>}
        <button type="button" className="btn s" style={{ marginTop: 10 }} disabled={pv?.busy} onClick={async () => {
          setPv({ busy: true });
          try {
            const fd = new FormData(formRef.current); fd.set('docs', kind);
            const res = await fetch('/admin/accounts/new/preview', { method: 'POST', body: fd });
            if (!res.ok) { setPv({ err: (await res.text()) || 'Could not make the preview.' }); return; }
            const meta = JSON.parse(decodeURIComponent(res.headers.get('x-preview') || '%7B%7D'));
            setPv({ url: URL.createObjectURL(await res.blob()), ...meta });
          } catch (e) { setPv({ err: String(e.message || e) }); }
        }}>{pv?.busy ? 'Making the preview…' : pv?.url ? 'Refresh preview' : 'Preview contract'}</button>
        {pv?.err && <div className="msg err" style={{ marginTop: 8 }}>{pv.err}</div>}
        {pv?.url && <div style={{ marginTop: 10 }}>
          <div className="small"><b>{pv.title}</b> (preview, not saved). <a href={pv.url} target="_blank" rel="noreferrer">Open full size</a></div>
          {pv.others?.length > 0 && <div className="sub small">Create also makes: {pv.others.join(', ')}.</div>}
          {pv.notes?.length > 0 && <ul className="small" style={{ margin: '6px 0' }}>{pv.notes.map((x, i) => <li key={i} style={/missing|left blank|no value|not found|fill in|no ssn|- left|blank:/i.test(x) ? { color: 'var(--bad, #b42318)', fontWeight: 600 } : undefined}>{x}</li>)}</ul>}
          <iframe src={pv.url} title="Contract preview" style={{ width: '100%', height: 560, border: '1px solid var(--line, #ddd)', borderRadius: 6, marginTop: 6 }} />
        </div>}
      </div>}
      <button className="btn p" style={{ marginTop: 16 }}>{kind === 'advance' ? 'Create MCA' : 'Create account'}{src === 'portal' ? ' and make the contract' : ''}</button>
    </form>
  </>);
}

import { fdate, money, todayNY } from '@/lib/fmt';
import { KINDS, kindFor, kindsFor } from '@/lib/contracts.mjs';
import { loadBrands } from '@/lib/data';
import { ConfirmButton } from '@/app/inputs';
import { EntityEditor } from './contracts-client';
import { saveCrossEntities, generateContract, sendContract, voidContract, remakeContract, sendViaDocuSign, checkDocuSign } from '../../contracts-actions';
import { dsReady } from '@/lib/docusign';

const STATUS = { draft: 'Draft (client can’t see it yet)', sent: 'Sent, waiting for signature', partly_signed: 'Partly signed', signed: 'Signed', void: 'Void' };
const when = (t) => (t ? new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

// Contracts on a deal: cross-collateral entities, generate from the deal's details, send to sign in the portal.
// notes that mean something the contract needs is missing: shown in red
const MISSING = /missing|left blank|no value|not found|fill in|no ssn|no signer|not made|- left|blank:/i;

export default async function Contracts({ sb, a, role, setup = true }) {
  const kinds = kindsFor((await loadBrands(sb)).map((b) => b.code));
  const canWrite = ['owner', 'accounting', 'underwriting', 'servicing'].includes(role);   // send, remake or delete drafts; contracts are made on New account
  const { data: list } = await sb.from('contracts').select('*').eq('account_id', a.id).order('created_at', { ascending: false });
  const paths = (list || []).flatMap((c) => [c.file_path, c.signed_path, ...(c.attachments || []).map((x) => x.path)]).filter(Boolean);
  const urls = paths.length ? (await sb.storage.from('deal-docs').createSignedUrls(paths, 900)).data || [] : [];
  const url = Object.fromEntries(urls.map((u) => [u.path, u.signedUrl]));
  const o1 = a.owners?.[0] || {}, o2 = a.owners?.[1] || {};
  const mca = a.mode === 'mca' || a.product === 'mca', word = mca ? 'Advance' : 'Draw';
  const ents = (a.crossEntities || []).map((e) => (typeof e === 'string' ? { name: e } : e));
  return (<div className="card" id="contracts"><h2>Contracts</h2>
    <h3 style={{ marginTop: 6 }}>Contracts on this deal</h3>
    <table className="tight"><thead><tr><th>Created</th><th>Agreement</th><th>Status</th><th>Signers</th><th>Files</th><th></th></tr></thead><tbody>
      {(list || []).map((c) => {
        const signed = (c.signatures || []).length, total = (c.signers || []).length;
        return (<tr key={c.id} style={c.status === 'void' ? { opacity: 0.55 } : undefined}>
          <td className="nw small">{when(c.created_at)}</td>
          <td>{c.title}<div className="sub small">{c.created_by}</div>
            {(c.notes || []).length > 0 && c.status !== 'void' && <details className="small" open={c.status === 'draft'} style={{ marginTop: 4 }}><summary><b>{c.status === 'draft' ? 'Check before sending' : 'Notes when made'}</b> ({c.notes.length})</summary>
              <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>{c.notes.map((n, i) => <li key={i} style={MISSING.test(n) ? { color: 'var(--bad, #b42318)', fontWeight: 600 } : undefined}>{n}</li>)}</ul></details>}
            {(c.attachments || []).length > 0 && <div className="small" style={{ marginTop: 4 }}>{c.attachments.map((x, i) => <span key={i}>{i ? ' · ' : 'With it: '}{url[x.path] ? <a href={url[x.path]} target="_blank" rel="noreferrer">{x.name}</a> : x.name}</span>)}</div>}</td>
          <td className="small">{STATUS[c.status]}{c.status === 'sent' && c.sent_at ? ` · ${when(c.sent_at)}` : ''}{c.status === 'partly_signed' ? ` · ${signed} of ${total}` : ''}{c.status === 'signed' ? ` · ${when(c.signed_at)}` : ''}{c.void_reason ? ` · ${c.void_reason}` : ''}{c.docusign_envelope_id ? <div className="sub">via DocuSign{c.docusign_status ? ` · ${c.docusign_status}` : ''}</div> : null}</td>
          <td className="small">{(c.signers || []).map((s, i) => { const g = (c.signatures || []).find((x) => x.slot === i); return <div key={i}>{s.name}{g ? <span style={{ color: 'var(--ok, #127a3d)' }}> ✓ {when(g.at)}</span> : ''}</div>; })}</td>
          <td className="small nw">{url[c.file_path] && <a className="btn s" href={url[c.file_path]} target="_blank" rel="noreferrer">{c.status === 'draft' ? 'Open draft' : 'Open as sent'}</a>}
            {url[c.signed_path] && <> · <a href={url[c.signed_path]} target="_blank" rel="noreferrer">{c.status === 'signed' ? 'Signed copy' : 'Signed so far'}</a></>}</td>
          <td className="nw">{canWrite && c.status === 'draft' && <form action={sendContract} style={{ display: 'inline' }}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="contract_id" value={c.id} />
              <ConfirmButton className="btn s" message="Send this contract to the client to sign in their portal? They will get an email.">Send to client</ConfirmButton></form>}
            {canWrite && c.status === 'draft' && dsReady() && <form action={sendViaDocuSign} style={{ display: 'inline', marginLeft: 4 }}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="contract_id" value={c.id} />
              <ConfirmButton className="btn s" message="Send this contract through DocuSign? Each signer gets DocuSign's email and signs there.">Send via DocuSign</ConfirmButton></form>}
            {canWrite && c.docusign_envelope_id && ['sent', 'partly_signed'].includes(c.status) && <form action={checkDocuSign} style={{ display: 'inline', marginLeft: 4 }}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="contract_id" value={c.id} />
              <button className="btn s">Check DocuSign</button></form>}
            {canWrite && c.status === 'draft' && c.draw_id && <form action={remakeContract} style={{ display: 'inline', marginLeft: 4 }}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="contract_id" value={c.id} />
              <ConfirmButton className="btn s" message="Remake this draft from the deal as it is now (bank account, SSNs, revenue, owners)? The old draft is replaced.">Remake</ConfirmButton></form>}
            {canWrite && c.status !== 'void' && (c.status !== 'signed' || role === 'owner') && <form action={voidContract} style={{ display: 'inline', marginLeft: 4 }}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="contract_id" value={c.id} />
              {c.status !== 'draft' && <input type="hidden" name="reason" value="Voided by staff" />}
              <ConfirmButton className="btn s d" message={c.status === 'draft' ? 'Delete this draft?' : 'Void this contract? The client will no longer see it. Signed copies are kept.'}>{c.status === 'draft' ? 'Delete' : 'Void'}</ConfirmButton></form>}</td>
        </tr>);
      })}
      {!list?.length && <tr><td className="empty" colSpan={6}>No contracts yet.</td></tr>}
    </tbody></table>
    {setup && <>    <h3 style={{ marginTop: 6 }}>Cross-collateral entities (entity guarantors)</h3>
    <div className="sub small" style={{ marginBottom: 6 }}>These fill the Entity Guarantor(s) lines of the agreement.</div>
    {setup && canWrite ? <EntityEditor accountId={a.id} entities={ents} orgState={a.orgState || ''} exclude={[a.legalName, a.name, a.dba]} action={saveCrossEntities} />
      : <div className="small">{ents.map((e) => e.name).join(', ') || 'None'}</div>}</>}
    {!setup && ents.length > 0 && <div className="small" style={{ marginTop: 8 }}>Entity guarantors: {ents.map((e) => e.name).join(', ')}</div>}

    {setup && canWrite && <details style={{ marginTop: 16 }} open={!list?.length}><summary><b>Generate a contract</b><span className="sub small"> · filled in from this deal, using counsel’s agreement</span></summary>
      <form action={generateContract} style={{ marginTop: 10 }}>
        <input type="hidden" name="account_id" value={a.id} />
        <div className="grid g6">
          <div><label>Agreement</label><select name="kind" defaultValue={kinds.includes(kindFor(a)) ? kindFor(a) : kinds[0]}>{kinds.map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select></div>
          <div><label>{word} for the confirmation / terms</label><select name="draw_id" defaultValue={a.draws.length ? a.draws[a.draws.length - 1].id : ''}>
            <option value="">None (leave the loan terms blank)</option>
            {a.draws.map((d, i) => <option key={d.id} value={d.id}>{word} #{i + 1} · {fdate(d.date)} · {money(d.amount)}</option>)}</select></div>
          <div><label>Agreement date</label><input type="date" name="date" defaultValue={todayNY()} /></div>
          <div><label>State of organization</label><input name="org_state" defaultValue={a.orgState || a.state || ''} /></div>
        </div>
        <div className="grid g6" style={{ marginTop: 8 }}>
          <div><label>Signer 1 name</label><input name="s1_name" defaultValue={o1.name || a.contact || ''} /></div>
          <div><label>Signer 1 title</label><input name="s1_title" defaultValue={o1.title || ''} /></div>
          <div><label>Signer 1 email (their portal login)</label><input name="s1_email" defaultValue={o1.email || a.email || ''} /></div>
          <div><label>Signer 2 name (optional guarantor)</label><input name="s2_name" defaultValue={o2.name || ''} /></div>
          <div><label>Signer 2 title</label><input name="s2_title" defaultValue={o2.title || ''} /></div>
          <div><label>Signer 2 email</label><input name="s2_email" defaultValue={o2.email || ''} /></div>
        </div>
        <details style={{ marginTop: 8 }}><summary className="small">Orange, Epic, Montium and Fantastic paper: early payoff, broker compensation, revenue</summary>
          <div className="sub small" style={{ margin: '6px 0' }}>Made with the contracts team’s document package: the contract (a second Connecticut contract over $250,000 on Epic and Fantastic paper), the early payoff addendum if tiers are given,
            and the state disclosure with its calculator where the state needs one (past practice: confirm the state list with counsel). Texas deals go on Fantastic’s loan paper. Each draft lists what to check before sending.</div>
          <div className="grid g6">
            {[1, 2, 3].map((n) => <div key={n}><label>Early payoff {n}: days</label><input name={`e${n}_days`} inputMode="numeric" placeholder={['30', '60', '90'][n - 1]} /></div>)}
            {[1, 2, 3].map((n) => <div key={n}><label>Early payoff {n}: factor (or % off below)</label><input name={`e${n}_factor`} inputMode="decimal" placeholder="e.g. 1.25" /></div>)}
            {[1, 2, 3].map((n) => <div key={n}><label>Early payoff {n}: % off the payback</label><input name={`e${n}_off`} inputMode="decimal" /></div>)}
            <div><label>Broker compensation ($, for the disclosure)</label><input name="broker_comp" inputMode="decimal" placeholder="from the deal's brokers" /></div>
            <div><label>Average monthly revenue</label><input name="avg_revenue" inputMode="decimal" defaultValue={a.monthlyRevenue || ''} /></div>
          </div>
          <label className="small" style={{ display: 'block', marginTop: 6 }}><input type="checkbox" name="epo_override" /> Use the early payoff form anyway if the days don’t match its printed 30 / 60 / 90 lines (Epic) or 30 / 60 (Fantastic)</label>
        </details>
        <details style={{ marginTop: 8 }}><summary className="small">More terms (optional; blank lines stay blank for counsel’s defaults)</summary>
          <div className="grid g6" style={{ marginTop: 6 }}>
            {[['t_depositBaseline', 'Deposit baseline (Schedule 1)'], ['t_depositCount', 'Deposit count baseline'], ['t_dscr', 'Debt-service-to-deposits test'], ['t_daca', 'Deposit-account control at closing'],
              ['t_riders', 'State riders / disclosures'], ['t_facilityFee', 'Facility fee (overrides the deal’s)'], ['t_otherFees', 'Other disclosed fees (Exhibit A)'], ['t_payoff', 'Existing loan / payoff amount'],
              ['t_defaultRate', 'Default rate'], ['t_lateFees', 'Late / returned-payment fees'], ['t_prepay', 'Prepayment terms'], ['t_purchasePct', 'Maximum purchased percentage (MCA)']]
              .map(([n, l]) => <div key={n}><label>{l}</label><input name={n} /></div>)}
          </div></details>
        <button className="btn" style={{ marginTop: 10 }}>Generate draft</button>
        <span className="sub small" style={{ marginLeft: 8 }}>Owners' SSNs go in from the deal (owner, accounting and underwriting only). Routing and account numbers go in only when owner or accounting generates it.</span>
      </form></details>}

    <div className="sub small" style={{ marginTop: 6 }}>Signed copies are also saved under Documents. DocuSign can be connected later instead of portal signing.</div>
  </div>);
}

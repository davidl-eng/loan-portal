import { money, fdate } from '@/lib/fmt';
import { DocUpload } from './docs-client';
import { deleteDealDoc, saveDocSharing } from '../../actions';
import { ConfirmButton } from '@/app/inputs';
import { ShareBox, ShareSave } from './share-box';

const KINDS = { application: 'Application', agreement: 'Signed agreement', bank_statement: 'Bank statement', id: 'ID', voided_check: 'Voided check', background: 'Background report', letter: 'Letter', other: 'Other' };

// Business details from the application, and the deal's documents.
export default async function DealInfoDocs({ sb, a, canDelete, undo }) {
  const { data: docs } = await sb.from('account_docs').select('*').eq('account_id', a.id).order('created_at', { ascending: false });
  const urls = docs?.length ? (await sb.storage.from('deal-docs').createSignedUrls(docs.map((d) => d.file_path), 600)).data || [] : [];
  const url = Object.fromEntries(urls.map((u) => [u.path, u.signedUrl]));
  const rows = [['Legal name', a.legalName], ['DBA', a.dba], ['Tax ID', a.ein], ['Entity', a.entityType], ['Industry', a.industry], ['Started', a.startDate && fdate(a.startDate)],
    ['Address', [a.address, [a.city, a.state].filter(Boolean).join(', '), a.zip].filter(Boolean).join(' ')], ['Website', a.website],
    ['Monthly revenue (stated)', a.monthlyRevenue != null && money(a.monthlyRevenue)], ['Requested', a.requested != null && money(a.requested)]].filter(([, v]) => v);
  return (<div className="card" id="docs"><h2>Business &amp; documents</h2>
    {rows.length > 0 && <div className="preview" style={{ marginTop: 0 }}>{rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>}
    {(a.owners || []).map((o, i) => <div key={i} className="small" style={{ marginTop: 6 }}><b>{o.name}</b>{[o.title, o.ownership != null && o.ownership + '%', o.email, o.cell].filter(Boolean).map((x) => ' · ' + x)}</div>)}
    {!rows.length && !(a.owners || []).length && <div className="sub small">No business details yet. Add them under Edit account &amp; terms.</div>}
    <h3 style={{ marginTop: 14 }}>Documents</h3>
    <div className="sub small">Tick <b>Merchant can see</b> on each document the merchant should open under My documents, then press Save. Everything starts staff only.</div>
    {undo && <form action={saveDocSharing} className="note row" style={{ marginTop: 8, gap: 10 }}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="is_undo" value="1" />
      {undo.ids.map((x) => <input key={x} type="hidden" name="ids" value={x} />)}{undo.on.map((x) => <input key={x} type="hidden" name="on" value={x} />)}
      <span>Saved. {undo.msg}</span><button className="btn s">Undo</button></form>}
    <table className="tight"><tbody>{(docs || []).map((d) => <tr key={d.id}><td>{KINDS[d.kind]}</td><td>{url[d.file_path] ? <a href={url[d.file_path]} target="_blank" rel="noreferrer">{d.file_name || 'file'}</a> : d.file_name}</td>
      <td className="small nw">{fdate(d.created_at.slice(0, 10))}</td>
      <td className="nw"><ShareBox formId={`share-${a.id}`} docId={d.id} shared={d.shared} disabled={!canDelete} /></td>
      <td>{canDelete && <form action={deleteDealDoc}><input type="hidden" name="account_id" value={a.id} /><input type="hidden" name="doc_id" value={d.id} /><ConfirmButton className="btn s d" message="Delete this document?">Delete</ConfirmButton></form>}</td></tr>)}
      {!docs?.length && <tr><td className="empty">No documents yet.</td></tr>}</tbody></table>
    {canDelete && docs?.length > 0 && <ShareSave formId={`share-${a.id}`} accountId={a.id} ids={docs.map((d) => d.id)} action={saveDocSharing} />}
    <DocUpload accountId={a.id} kinds={KINDS} />
  </div>);
}

// Documents a merchant can open from their screen: the deal documents underwriting marked "Merchant can see"
// (agreements and letters start shared) and contracts sent to them in the portal. Links last 30 minutes.
// `client` must be allowed to read this deal's documents: the portal passes the service client, scoped here to one deal.
const KIND = { application: 'Application', agreement: 'Agreement', bank_statement: 'Bank statement', id: 'ID', voided_check: 'Voided check', background: 'Background report', letter: 'Letter / addendum', other: 'Document' };

export async function merchantDocs(client, accountId) {
  const [{ data: docs }, { data: cs }] = await Promise.all([
    client.from('account_docs').select('id,kind,file_path,file_name,created_at').eq('account_id', accountId).eq('shared', true).order('created_at', { ascending: false }),
    client.from('contracts').select('id,title,status,signed_at,sent_at,created_at,file_path,signed_path').eq('account_id', accountId).in('status', ['sent', 'partly_signed', 'signed']).order('created_at', { ascending: false }),
  ]);
  const rows = [
    ...(cs || []).map((c) => ({ id: 'c' + c.id, date: String(c.signed_at || c.sent_at || c.created_at).slice(0, 10), title: c.title, type: c.status === 'signed' ? 'Signed contract' : 'Contract to sign', path: c.status === 'signed' ? c.signed_path : c.file_path })),
    // a contract signed in the portal is also filed as an agreement document: list it once
    ...(docs || []).filter((d) => !(cs || []).some((c) => c.signed_path === d.file_path)).map((d) => ({ id: 'd' + d.id, date: String(d.created_at).slice(0, 10), title: d.kind === 'agreement' ? 'Signed agreement' : (d.file_name || KIND[d.kind] || 'Document').replace(/\.pdf$/i, ''), type: d.kind === 'agreement' ? (d.file_name || '') : KIND[d.kind] || 'Document', path: d.file_path })),
  ].filter((r) => r.path);
  if (!rows.length) return [];
  const { data: urls } = await client.storage.from('deal-docs').createSignedUrls(rows.map((r) => r.path), 1800);
  const u = Object.fromEntries((urls || []).map((x) => [x.path, x.signedUrl]));
  return rows.map(({ path, ...r }) => ({ ...r, url: u[path] || null })).sort((a, b) => (a.date < b.date ? 1 : -1));
}

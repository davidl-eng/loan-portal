'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase/client';

// Uploads straight from the browser to storage (no size squeeze through the server), then records it on the deal.
export function DocUpload({ accountId, kinds }) {
  const [kind, setKind] = useState('agreement'), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false); const router = useRouter();
  async function up(file) {
    if (!file) return; setMsg('');
    if (!/^(image\/(png|jpeg|webp)|application\/pdf)$/.test(file.type)) return setMsg('Use a PDF or a photo (JPG, PNG). iPhone HEIC photos: upload a screenshot of the photo.');
    if (file.size > 25 * 1024 * 1024) return setMsg('Files must be under 25 MB.');
    setBusy(true); const sb = supabaseBrowser();
    const ext = file.type === 'application/pdf' ? 'pdf' : file.type.split('/')[1];
    const path = `deals/${accountId}/${crypto.randomUUID()}.${ext}`;
    const u = await sb.storage.from('deal-docs').upload(path, file, { contentType: file.type });
    if (u.error) { setBusy(false); return setMsg('Upload failed: ' + u.error.message); }
    const { data: { user } } = await sb.auth.getUser();
    const r = await sb.from('account_docs').insert({ account_id: accountId, kind, file_path: path, file_name: file.name.slice(0, 120), uploaded_by: user?.email || null });
    setBusy(false); if (r.error) return setMsg(r.error.message);
    router.refresh();
  }
  return (<div className="row" style={{ gap: 6, marginTop: 8, alignItems: 'end' }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); up(e.dataTransfer.files[0]); }}>
    <div><label>Type</label><select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 'auto' }}>{Object.entries(kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
    <label className="btn" style={{ margin: 0 }}>{busy ? 'Uploading…' : 'Upload (or drop a file here)'}<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => { up(e.target.files[0]); e.target.value = ''; }} /></label>
    {msg && <span className="small" style={{ color: 'var(--bad)' }}>{msg}</span>}
  </div>);
}

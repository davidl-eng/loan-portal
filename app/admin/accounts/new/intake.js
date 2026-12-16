'use client';
import { useState } from 'react';
import AccountFields from '../../account-fields';
import { mapApplication, pairsFromLines } from '@/lib/appparse.mjs';
import { pdfLines } from '@/lib/pdftext';
import { supabaseBrowser } from '@/lib/supabase/client';

const LABELS = { legal_name: 'Legal name', dba: 'DBA', ein: 'Tax ID (EIN)', entity_type: 'Entity type', industry: 'Industry', start_date: 'Business started', address: 'Address', city: 'City', state: 'State', zip: 'ZIP',
  website: 'Website', email: 'Business email', phone: 'Business phone', cell: 'Cell', monthly_revenue: 'Monthly revenue', annual_revenue: 'Annual revenue', requested: 'Amount requested' };

// New account: drop the application PDF to fill the form. Everything is read on this computer; the PDF is stored on the deal.
export default function IntakeForm({ brands, action }) {
  const [a, setA] = useState({}), [ver, setVer] = useState(0), [st, setSt] = useState(null), [busy, setBusy] = useState(false), [doc, setDoc] = useState(null);
  async function take(file) {
    if (!file) return;
    if (!/pdf$/i.test(file.type) && !/\.pdf$/i.test(file.name)) return setSt({ err: 'Drop the application as a PDF. Photos and scans can be attached to the deal afterwards, but they can\'t be read yet.' });
    if (file.size > 25 * 1024 * 1024) return setSt({ err: 'That PDF is over 25 MB.' });
    setBusy(true); setSt(null);
    try {
      const { lines, fields } = await pdfLines(file);
      const r = mapApplication(pairsFromLines(lines));
      const f = r.fields, o = r.owners;
      const next = { name: f.dba || f.legal_name, legalName: f.legal_name, dba: f.dba, ein: f.ein, entityType: f.entity_type, industry: f.industry, startDate: f.start_date, address: f.address, city: f.city, state: f.state, zip: f.zip,
        website: f.website, monthlyRevenue: f.monthly_revenue ?? (f.annual_revenue ? Math.round(f.annual_revenue / 12) : undefined), requested: f.requested, limit: f.requested,
        email: f.email || o[0]?.email, phone: f.phone, cell: o[0]?.cell || f.cell, contact: o[0]?.name, owners: o };
      setA(next); setVer((v) => v + 1);
      const path = `intake/${crypto.randomUUID()}.pdf`;
      const up = await supabaseBrowser().storage.from('deal-docs').upload(path, file, { contentType: 'application/pdf' });
      setDoc(up.error ? null : { path, name: file.name });
      const n = r.found.length;
      setSt(n ? { ok: `Filled ${n} field${n === 1 ? '' : 's'} from ${file.name}${fields ? ' (fillable form)' : ''}. Check them against the PDF before creating the account.${up.error ? ' The PDF could not be saved to the deal: ' + up.error.message : ''}`, found: r.found }
        : { err: `Nothing could be read from ${file.name}. If it's a scan or photo, its text isn't readable yet; type the details in.${up.error ? '' : ' The PDF will still be saved on the deal.'}` });
    } catch (e) { setSt({ err: 'Could not read that PDF: ' + (e.message || e) }); }
    setBusy(false);
  }
  return (<>
    <div className="card" style={{ marginTop: 16, maxWidth: 760, borderStyle: 'dashed', textAlign: 'center' }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files[0]); }}>
      <b>Drop the application here</b> <span className="sub">(PDF)</span>, or <label className="btn s" style={{ margin: '0 4px' }}>choose file<input type="file" accept="application/pdf,.pdf" style={{ display: 'none' }} onChange={(e) => { take(e.target.files[0]); e.target.value = ''; }} /></label>
      <div className="sub small" style={{ marginTop: 4 }}>{busy ? 'Reading…' : 'The form below fills in from it. SSNs and dates of birth are never copied. The PDF is saved on the deal as its application.'}</div>
      {st?.err && <div className="msg err" style={{ marginTop: 8, textAlign: 'left' }}>{st.err}</div>}
      {st?.ok && <div className="msg ok" style={{ marginTop: 8, textAlign: 'left' }}>{st.ok}
        <div className="small" style={{ marginTop: 4 }}>{st.found.map((x) => `${LABELS[x.key] || x.key.replace(/^owner(\d)_/, 'Owner $1 ').replace(/_/g, ' ')}: ${x.value}`).join(' · ')}</div></div>}
    </div>
    <form action={action} className="card" style={{ marginTop: 16, maxWidth: 760 }}>
      {doc && <><input type="hidden" name="application_path" value={doc.path} /><input type="hidden" name="application_name" value={doc.name} /></>}
      <AccountFields key={ver} a={a} brands={brands} />
      <button className="btn p" style={{ marginTop: 16 }}>Create account</button>
    </form>
  </>);
}

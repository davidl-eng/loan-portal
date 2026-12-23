'use client';
import { useRef } from 'react';

// "Merchant can see" tick box for one deal document: ticking or unticking saves straight away.
export default function ShareBox({ accountId, docId, shared, action, disabled }) {
  const f = useRef(null);
  return (<form ref={f} action={action} style={{ display: 'inline' }}>
    <input type="hidden" name="account_id" value={accountId} /><input type="hidden" name="doc_id" value={docId} />
    <input type="hidden" name="shared" value={shared ? 'no' : 'yes'} />
    <label className="small nw" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 400, margin: 0 }} title="Ticked: the merchant can open this under My documents on their screen.">
      <input type="checkbox" checked={!!shared} disabled={disabled} onChange={() => f.current?.requestSubmit()} style={{ width: 'auto', margin: 0 }} /> Merchant can see
    </label>
  </form>);
}

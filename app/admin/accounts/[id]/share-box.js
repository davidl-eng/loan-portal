'use client';
import { useState, useEffect } from 'react';

// "Merchant can see" tick boxes for a deal's documents. Tick or untick as many as you like, then press Save once.
// The boxes sit in the table rows and belong to one form (by its id), so the page doesn't reload on every click.
export function ShareBox({ formId, docId, shared, disabled }) {
  return (<label className="small nw" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontWeight: 400, margin: 0, cursor: disabled ? 'default' : 'pointer' }} title="Ticked: the merchant can open this under My documents on their screen.">
    <input type="checkbox" form={formId} name="on" value={docId} defaultChecked={!!shared} disabled={disabled} data-was={shared ? '1' : ''}
      onChange={() => window.dispatchEvent(new Event('share-changed'))} style={{ width: 'auto', margin: 0 }} /> Merchant can see
  </label>);
}

export function ShareSave({ formId, accountId, ids, action }) {
  const [changed, setChanged] = useState(0);
  useEffect(() => {
    const count = () => setChanged([...document.querySelectorAll(`input[form="${formId}"][name="on"]`)].filter((b) => b.checked !== !!b.dataset.was).length);
    window.addEventListener('share-changed', count); return () => window.removeEventListener('share-changed', count);
  }, [formId]);
  return (<form id={formId} action={action} className="row" style={{ gap: 10, marginTop: 8, alignItems: 'center' }}>
    <input type="hidden" name="account_id" value={accountId} />{ids.map((id) => <input key={id} type="hidden" name="ids" value={id} />)}
    <button className="btn s p" disabled={!changed}>Save who can see</button>
    <span className="sub small">{changed ? `${changed} change${changed === 1 ? '' : 's'} not saved yet` : 'Tick the documents the merchant should see, then Save.'}</span>
  </form>);
}

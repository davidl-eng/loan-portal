// DocuSign eSignature (REST v2.1) with JWT sign-in: the portal sends as the DocuSign user whose ID is in Vercel settings,
// after that user has clicked the one-time consent link (/api/docusign/consent). Keys live only in environment variables.
import crypto from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { signSpots } from './contracts.mjs';

const E = process.env;
const AUTH = E.DOCUSIGN_AUTH_HOST || 'account-d.docusign.com';          // sandbox; account.docusign.com when live
const BASE = (E.DOCUSIGN_BASE_URI || 'https://demo.docusign.net') + '/restapi/v2.1';
export const SITE = E.NEXT_PUBLIC_SITE_URL || 'https://portal.trueline.capital';
export const dsReady = () => !!(E.DOCUSIGN_INTEGRATION_KEY && E.DOCUSIGN_USER_ID && E.DOCUSIGN_ACCOUNT_ID && E.DOCUSIGN_PRIVATE_KEY);
export const consentUrl = () => `https://${AUTH}/oauth/auth?${new URLSearchParams({ response_type: 'code', scope: 'signature impersonation', client_id: E.DOCUSIGN_INTEGRATION_KEY || '', redirect_uri: `${SITE}/api/docusign/callback` })}`;

// A key pasted into a one-line box loses its line breaks: rebuild the PEM layout.
function pem(raw) {
  const k = String(raw || '').replace(/\\n/g, '\n').trim();
  const m = k.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) return k;
  const body = m[2].replace(/\s+/g, '');
  return `-----BEGIN ${m[1]}-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END ${m[1]}-----\n`;
}
const b64u = (x) => Buffer.from(x).toString('base64url');

let cached = null;
async function token() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.t;
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ iss: E.DOCUSIGN_INTEGRATION_KEY, sub: E.DOCUSIGN_USER_ID, aud: AUTH, iat: now, exp: now + 3600, scope: 'signature impersonation' }));
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), pem(E.DOCUSIGN_PRIVATE_KEY)).toString('base64url');
  const r = await fetch(`https://${AUTH}/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${body}.${sig}` }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error === 'consent_required' ? 'consent_required' : `DocuSign sign-in failed: ${j.error_description || j.error || r.status}`); e.code = j.error; throw e; }
  cached = { t: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.t;
}
async function api(path, opts = {}) {
  const r = await fetch(`${BASE}/accounts/${E.DOCUSIGN_ACCOUNT_ID}${path}`, { ...opts, headers: { Authorization: `Bearer ${await token()}`, ...(opts.body && !opts.raw ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) } });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(`DocuSign: ${j.message || j.errorCode || r.status}`); }
  return opts.bytes ? new Uint8Array(await r.arrayBuffer()) : r.json();
}

// Tabs at the spots the portal already stamps (pdf points, origin bottom-left) -> DocuSign (origin top-left).
async function tabsFor(bytes, kind, signMap, slot) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const H = pdf.getPages().map((p) => p.getHeight());
  const S = signSpots(kind, signMap)[slot] || { sig: [], date: [], initials: [] };
  const at = (n, x, y, up) => ({ documentId: '1', pageNumber: String(n), xPosition: String(Math.round(x)), yPosition: String(Math.max(0, Math.round((H[n - 1] || 792) - y - up))) });
  return {
    signHereTabs: S.sig.filter(([n]) => H[n - 1]).map(([n, x, y]) => ({ ...at(n, x, y, 24), scaleValue: '0.8' })),
    dateSignedTabs: S.date.filter(([n]) => H[n - 1]).map(([n, x, y]) => ({ ...at(n, x, y, 9), font: 'helvetica', fontSize: 'size9' })),
    initialHereTabs: S.initials.filter(([n]) => H[n - 1]).map(([n, x, y]) => ({ ...at(n, x, y, 16), scaleValue: '0.6' })),
  };
}

export async function createEnvelope({ bytes, kind, signMap, title, signers, contractId, from }) {
  const recipients = { signers: await Promise.all(signers.map(async (s, i) => ({ email: s.email, name: s.name, recipientId: String(i + 1), routingOrder: '1', tabs: await tabsFor(bytes, kind, signMap, i) }))) };
  const env = {
    emailSubject: `Please sign: ${title}`.slice(0, 100), emailBlurb: `Your ${title} from ${from} is ready to sign.`,
    documents: [{ documentId: '1', name: `${title}.pdf`, fileExtension: 'pdf', documentBase64: Buffer.from(bytes).toString('base64') }],
    recipients, status: 'sent', customFields: { textCustomFields: [{ name: 'portal_contract', value: contractId, show: 'false' }] },
    eventNotification: { url: `${SITE}/api/docusign/webhook`, requireAcknowledgment: 'true', loggingEnabled: 'true', eventData: { version: 'restv2.1', format: 'json', includeData: [] },
      events: ['envelope-sent', 'envelope-delivered', 'envelope-completed', 'envelope-declined', 'envelope-voided', 'recipient-completed'] },
  };
  return api('/envelopes', { method: 'POST', body: JSON.stringify(env) });
}
export const envelope = (id) => api(`/envelopes/${id}?include=recipients`);
export const envelopeRecipients = (id) => api(`/envelopes/${id}/recipients`);
export const signedPdf = (id) => api(`/envelopes/${id}/documents/combined?certificate=true`, { bytes: true });
export const voidEnvelope = (id, reason) => api(`/envelopes/${id}`, { method: 'PUT', body: JSON.stringify({ status: 'voided', voidedReason: reason || 'Voided by staff' }) });

// Brings one contract up to date with its envelope: status, who signed, and on completion the signed PDF (with DocuSign's
// certificate) saved on the deal. Reads DocuSign itself, so a webhook body is never trusted.
export async function syncContract(admin, c) {
  const e = await envelope(c.docusign_envelope_id);
  const st = e.status; // sent, delivered, completed, declined, voided
  const done = (e.recipients?.signers || []).filter((r) => r.status === 'completed');
  const signatures = done.map((r) => ({ slot: Number(r.recipientId) - 1, name: r.name, email: String(r.email || '').toLowerCase(), typed: r.name, at: r.signedDateTime, via: 'DocuSign' }));
  const patch = { docusign_status: st, signatures };
  if (st === 'completed' && c.status !== 'signed') {
    const bytes = await signedPdf(c.docusign_envelope_id);
    const path = `contracts/${c.account_id}/${c.id}-signed-docusign.pdf`;
    const up = await admin.storage.from('deal-docs').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
    if (up.error) throw new Error(up.error.message);
    Object.assign(patch, { status: 'signed', signed_at: e.completedDateTime || new Date().toISOString(), signed_path: path, signed_sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
    await admin.from('account_docs').insert({ account_id: c.account_id, kind: 'agreement', file_path: path, file_name: `${c.title} (signed, DocuSign).pdf`.slice(0, 120), uploaded_by: 'Signed in DocuSign' });
  } else if (['declined', 'voided'].includes(st) && c.status !== 'void') Object.assign(patch, { status: 'void', voided_at: new Date().toISOString(), void_reason: `DocuSign: ${st}` });
  else if (c.status === 'sent' && done.length) patch.status = 'partly_signed';
  await admin.from('contracts').update(patch).eq('id', c.id);
  return { st, signed: done.length, total: (e.recipients?.signers || []).length };
}

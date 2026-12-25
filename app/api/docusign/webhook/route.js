import { supabaseAdmin } from '@/lib/supabase/admin';
import { syncContract, dsReady } from '@/lib/docusign';
export const dynamic = 'force-dynamic';
// DocuSign Connect calls this when an envelope changes. Only the envelope ID is taken from the call; its status and
// documents are read from DocuSign with the portal's own keys, and only for envelopes the portal sent.
export async function POST(req) {
  const body = (await req.text()).slice(0, 200000);
  const id = (body.match(/"envelopeId"\s*:\s*"([0-9a-fA-F-]{36})"/) || body.match(/<EnvelopeID>([0-9a-fA-F-]{36})<\/EnvelopeID>/i) || [])[1];
  if (!id || !dsReady()) return new Response('ok');
  const admin = supabaseAdmin();
  const { data: c } = admin ? await admin.from('contracts').select('*').eq('docusign_envelope_id', id.toLowerCase()).maybeSingle() : { data: null };
  if (!c) return new Response('ok');
  try { await syncContract(admin, c); } catch (e) { return new Response('retry', { status: 500 }); }
  return new Response('ok');
}

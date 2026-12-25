import { redirect } from 'next/navigation';
export const dynamic = 'force-dynamic';
// DocuSign returns here after consent. Sign-in uses the JWT keys, so the code in the address isn't needed.
export async function GET(req) {
  const err = new URL(req.url).searchParams.get('error');
  redirect('/admin?' + new URLSearchParams(err ? { err: `DocuSign was not connected: ${err}` } : { ok: 'DocuSign is connected. Drafts now have a Send via DocuSign button.' }));
}

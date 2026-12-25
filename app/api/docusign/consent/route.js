import { redirect } from 'next/navigation';
import { staffOnly } from '@/app/admin/guard';
import { consentUrl, dsReady } from '@/lib/docusign';
export const dynamic = 'force-dynamic';
// One-time: the DocuSign user in Vercel settings allows the portal to send envelopes as them. Owner only.
export async function GET() {
  const { profile } = await staffOnly();
  if (profile.role !== 'owner') redirect('/admin');
  if (!dsReady()) redirect('/admin?err=' + encodeURIComponent('DocuSign keys are not set in Vercel yet.'));
  redirect(consentUrl());
}

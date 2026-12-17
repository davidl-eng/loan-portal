import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { runDue } from '@/lib/jobs';

export const dynamic = 'force-dynamic';
// The database's scheduler posts a one-time ticket it just created; anything else is refused.
export async function POST(req) {
  const { nonce } = await req.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(String(nonce || ''))) return NextResponse.json({ ok: false }, { status: 401 });
  const sb = supabaseAdmin(); if (!sb) return NextResponse.json({ ok: false, why: 'not configured' }, { status: 500 });
  const { data } = await sb.from('job_kicks').delete().eq('nonce', nonce).gte('created_at', new Date(Date.now() - 10 * 60000).toISOString()).select('nonce');
  if (!data?.length) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json({ ok: true, ...(await runDue(sb)) });
}

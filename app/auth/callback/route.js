import { NextResponse } from 'next/server';
import { supabaseServer } from '@/lib/supabase/server';

// Email links (confirm a new login, reset a password) land here and are swapped for a session.
export async function GET(req) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const next = url.searchParams.get('next');
  const dest = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
  if (code) {
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (error) return NextResponse.redirect(new URL('/login?err=' + encodeURIComponent('That link has expired. Please try again.'), url));
  }
  return NextResponse.redirect(new URL(dest, url));
}

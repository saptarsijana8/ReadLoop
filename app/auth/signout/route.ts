import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { DEMO_SESSION_COOKIE } from '@/lib/demo-cookies';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * POST /auth/signout - clears the session cookies and returns to /login.
 * Only POST is allowed so a link or image cannot sign the user out by accident.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  (await cookies()).set(DEMO_SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  const url = new URL('/login', request.url);
  return NextResponse.redirect(url, { status: 303 });
}

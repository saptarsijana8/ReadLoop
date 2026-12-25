import { cookies } from 'next/headers';
import { DEMO_SESSION_COOKIE, getDemoEmail } from '@/lib/demo-cookies';
import { getDemoCredentials } from '@/lib/demo';
import { jsonError, jsonOk } from '@/lib/http';
import { createDemoServerClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * POST /auth/demo - server-side sign-in to the shared demo account.
 * DEMO_EMAIL and DEMO_PASSWORD are read only on the server; the resulting
 * Supabase session cookies are HttpOnly so browser JS cannot use the demo
 * token to edit the account, change passwords or call Supabase REST directly.
 */
export async function POST(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError(403, 'forbidden', 'Invalid request origin.');
  }

  const credentials = getDemoCredentials();
  if (!credentials || !getDemoEmail()) {
    return jsonError(
      503,
      'server_error',
      'Demo sign-in is not configured on this deployment.',
    );
  }

  const supabase = await createDemoServerClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: credentials.email,
    password: credentials.password,
  });
  if (error) {
    return jsonError(
      502,
      'server_error',
      'Could not start the demo session right now. Please try again or sign in with your own account.',
    );
  }

  (await cookies()).set(DEMO_SESSION_COOKIE, '1', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });

  return jsonOk({ ok: true });
}

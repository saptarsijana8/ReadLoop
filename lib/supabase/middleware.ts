import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { DEMO_SESSION_COOKIE } from '@/lib/demo-cookies';
import type { Database } from '@/types/database';

export interface SessionUpdate {
  response: NextResponse;
  user: { id: string; email?: string } | null;
}

/**
 * Refreshes the Supabase auth session (rotating cookies) and returns the
 * response that carries the updated cookies plus the current user, if any.
 */
export async function updateSession(request: NextRequest): Promise<SessionUpdate> {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return { response, user: null };
  }

  const isDemoSession = request.cookies.get(DEMO_SESSION_COOKIE)?.value === '1';
  const secure = process.env.NODE_ENV === 'production';
  const supabase = createServerClient<Database>(url, anonKey, {
    ...(isDemoSession ? { cookieOptions: { httpOnly: true, secure } } : {}),
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(
            name,
            value,
            isDemoSession ? { ...options, httpOnly: true, secure } : options,
          );
        }
        if (headers) {
          for (const [key, value] of Object.entries(headers)) {
            response.headers.set(key, value);
          }
        }
      },
    },
  });

  // getUser() validates the access token with Supabase Auth. Do not trust
  // getSession() in server code because it only reads the cookie.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return {
    response,
    user: user ? { id: user.id, email: user.email } : null,
  };
}

/** Copies refreshed auth cookies from the updateSession response to a redirect. */
export function redirectWithCookies(url: URL, source: NextResponse): NextResponse {
  const redirect = NextResponse.redirect(url);
  for (const cookie of source.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  return redirect;
}

import 'server-only';

import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { DEMO_SESSION_COOKIE } from '@/lib/demo-cookies';
import type { Database } from '@/types/database';

export function getSupabaseEnv(): { url: string; anonKey: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.',
    );
  }
  return { url, anonKey };
}

/**
 * Request-scoped Supabase client for Server Components, Route Handlers and
 * Server Actions. Always create a fresh client per request.
 */
export async function createClient() {
  const { url, anonKey } = getSupabaseEnv();
  const cookieStore = await cookies();
  // Demo sessions are signed in server-side with HttpOnly auth cookies so
  // browser JS cannot call Supabase Auth or PostgREST with the demo token.
  const isDemoSession = cookieStore.get(DEMO_SESSION_COOKIE)?.value === '1';
  const secure = process.env.NODE_ENV === 'production';

  return createServerClient<Database>(url, anonKey, {
    ...(isDemoSession ? { cookieOptions: { httpOnly: true, secure } } : {}),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(
              name,
              value,
              isDemoSession ? { ...options, httpOnly: true, secure } : options,
            );
          }
        } catch {
          // Server Components cannot write cookies. Safe to ignore because the
          // middleware refreshes the session on every request.
        }
      },
    },
  });
}

/** Server-only Supabase client used exclusively by POST /auth/demo. */
export async function createDemoServerClient() {
  const { url, anonKey } = getSupabaseEnv();
  const cookieStore = await cookies();
  const secure = process.env.NODE_ENV === 'production';

  return createServerClient<Database>(url, anonKey, {
    cookieOptions: { httpOnly: true, secure },
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          cookieStore.set(name, value, { ...options, httpOnly: true, secure });
        }
      },
    },
  });
}

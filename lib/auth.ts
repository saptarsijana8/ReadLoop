import 'server-only';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { isValidTimeZone } from '@/lib/utils';

/** Returns the authenticated user (validated with Supabase Auth) or null. */
export async function getAuthUser(): Promise<User | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
}

/** For Server Components: redirects to /login when there is no session. */
export async function requirePageUser(): Promise<User> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  return user;
}

/**
 * Best-effort IANA time zone for display only. On Vercel the
 * x-vercel-ip-timezone header is set from the visitor's IP; otherwise UTC.
 * Due dates are always stored and compared in UTC.
 */
export async function getUserTimeZone(): Promise<string> {
  const headerStore = await headers();
  const timeZone = headerStore.get('x-vercel-ip-timezone');
  return isValidTimeZone(timeZone) ? timeZone : 'UTC';
}

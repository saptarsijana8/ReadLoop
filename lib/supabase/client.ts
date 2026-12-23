'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/types/database';

export type BrowserSupabaseClient = ReturnType<typeof createBrowserClient<Database>>;

let cachedClient: BrowserSupabaseClient | null = null;

/**
 * Browser Supabase client (cookie based, via @supabase/ssr).
 * Created lazily so the module can be imported during prerendering before
 * environment variables are needed. Only the public anon key is used here.
 */
export function getBrowserClient(): BrowserSupabaseClient {
  if (cachedClient) return cachedClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.local.',
    );
  }

  cachedClient = createBrowserClient<Database>(url, anonKey);
  return cachedClient;
}

/** True when the public Supabase environment variables are present. */
export function isBrowserSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { User } from '@supabase/supabase-js';
import { DEMO_GENERATIONS_COOKIE, getDemoEmail, isDemoEmail } from '@/lib/demo-cookies';
import { jsonError } from '@/lib/http';

const GENERATION_WINDOW_MS = 60 * 60 * 1000;
const DEFAULT_DEMO_GENERATION_LIMIT = 3;
const MAX_DEMO_GENERATION_LIMIT = 10; // Matches the database ledger's hard ceiling.

/**
 * Per-server-instance counter for demo generations. On Vercel this is best-effort
 * across warm invocations of one instance; the signed per-browser cookie below
 * and the database's reserve_lesson_generation() ledger (10/hour) are the
 * durable bounds.
 */
const instanceGenerations = new Map<string, number[]>();

export const DEMO_FORBIDDEN_MESSAGE =
  'The demo account is shared, so deleting data, editing the account and changing passwords are disabled. Create your own account to do that.';

interface DemoCredentials {
  email: string;
  password: string;
}

/** Reads DEMO_EMAIL / DEMO_PASSWORD from server env only; never exposed to the client. */
export function getDemoCredentials(): DemoCredentials | null {
  const email = getDemoEmail();
  const password = process.env.DEMO_PASSWORD?.trim();
  if (!email || !password) return null;
  return { email, password };
}

export function isDemoConfigured(): boolean {
  return getDemoCredentials() !== null;
}

/** Identifies the demo account from Supabase Auth's verified user email. */
export function isDemoUser(user: User | null | undefined): boolean {
  return isDemoEmail(user?.email);
}

/** Standard 403 response for demo-only restrictions. */
export function demoForbiddenResponse() {
  return jsonError(403, 'forbidden', DEMO_FORBIDDEN_MESSAGE);
}

/** Returns a 403 response when the signed-in user is the demo account, else null. */
export function assertNotDemoUser(user: User | null | undefined) {
  return isDemoUser(user) ? demoForbiddenResponse() : null;
}

/** Configurable per-hour demo generation cap, clamped to the DB ledger ceiling. */
export function getDemoGenerationLimit(): number {
  const raw = Number(process.env.DEMO_GENERATION_LIMIT);
  if (!Number.isInteger(raw) || raw < 1) return DEFAULT_DEMO_GENERATION_LIMIT;
  return Math.min(raw, MAX_DEMO_GENERATION_LIMIT);
}

function demoSecret(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const password = process.env.DEMO_PASSWORD?.trim();
  if (!url || !password) return null;
  return `readloop-demo:${url}:${password}`;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

interface DemoCounter {
  windowStartMs: number;
  count: number;
}

/** Reads and verifies the HMAC-signed HttpOnly demo generation counter. */
async function readDemoCounter(secret: string): Promise<DemoCounter> {
  const fallback = (): DemoCounter => ({ windowStartMs: Date.now(), count: 0 });
  const raw = (await cookies()).get(DEMO_GENERATIONS_COOKIE)?.value;
  if (!raw) return fallback();

  const parts = raw.split('.');
  if (parts.length !== 3) return fallback();
  const [startStr, countStr, signature] = parts;
  if (!startStr || !countStr || !signature) return fallback();

  const windowStartMs = Number(startStr);
  const count = Number(countStr);
  if (
    !Number.isFinite(windowStartMs) ||
    windowStartMs <= 0 ||
    !Number.isInteger(count) ||
    count < 0
  ) {
    return fallback();
  }

  const expected = sign(`${startStr}.${countStr}`, secret);
  if (signature.length !== expected.length) return fallback();
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return fallback();
  if (Date.now() - windowStartMs >= GENERATION_WINDOW_MS) return fallback();

  return { windowStartMs, count };
}

function recentInstanceGenerations(userId: string, now: number): number[] {
  const recent = (instanceGenerations.get(userId) ?? []).filter(
    (timestamp) => now - timestamp < GENERATION_WINDOW_MS,
  );
  instanceGenerations.set(userId, recent);
  return recent;
}

/**
 * Checks the shared demo cap before reserving a database generation slot.
 * Returns the seconds until the cap resets when blocked.
 */
export async function checkDemoGenerationLimit(userId: string): Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
  limit: number;
}> {
  const now = Date.now();
  const limit = getDemoGenerationLimit();
  const secret = demoSecret();
  const counter = secret
    ? await readDemoCounter(secret)
    : { windowStartMs: now, count: 0 };
  const timestamps = recentInstanceGenerations(userId, now);

  if (counter.count < limit && timestamps.length < limit) {
    return { allowed: true, retryAfterSeconds: 0, limit };
  }

  const cookieResetMs =
    counter.count >= limit ? counter.windowStartMs + GENERATION_WINDOW_MS : now;
  const instanceResetMs =
    timestamps.length >= limit && timestamps[0] !== undefined
      ? timestamps[0] + GENERATION_WINDOW_MS
      : now;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((Math.max(cookieResetMs, instanceResetMs) - now) / 1000),
  );
  return { allowed: false, retryAfterSeconds, limit };
}

/** Records one successful demo lesson generation in the signed cookie and memory. */
export async function recordDemoGeneration(userId: string): Promise<void> {
  const now = Date.now();
  const secret = demoSecret();
  if (secret) {
    const counter = await readDemoCounter(secret);
    const windowExpired = now - counter.windowStartMs >= GENERATION_WINDOW_MS;
    const windowStartMs = windowExpired ? now : counter.windowStartMs;
    const count = windowExpired ? 1 : counter.count + 1;
    const payload = `${windowStartMs}.${count}`;
    const value = `${payload}.${sign(payload, secret)}`;
    (await cookies()).set(DEMO_GENERATIONS_COOKIE, value, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: Math.ceil(GENERATION_WINDOW_MS / 1000),
    });
  }

  const timestamps = recentInstanceGenerations(userId, now);
  timestamps.push(now);
  instanceGenerations.set(userId, timestamps);
}

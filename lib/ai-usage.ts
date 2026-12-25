import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import type { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { isDemoUser } from '@/lib/demo';
import { jsonError } from '@/lib/http';
import { createClient } from '@/lib/supabase/server';

export const AI_USAGE_KINDS = ['recommend', 'tts', 'stt'] as const;
export type AiUsageKind = (typeof AI_USAGE_KINDS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;
const AI_USAGE_COOKIE = 'readloop_ai_usage';

/** Daily caps per user; mirrored by supabase/migrations/002_ai_usage.sql. */
export const AI_DAILY_CAPS: Record<AiUsageKind, number> = {
  recommend: 10,
  tts: 40,
  stt: 20,
};

/** Lower caps for the shared demo account, enforced in the Next.js server layer. */
export const DEMO_AI_DAILY_CAPS: Record<AiUsageKind, number> = {
  recommend: 3,
  tts: 10,
  stt: 5,
};

const KIND_LABELS: Record<AiUsageKind, string> = {
  recommend: 'book recommendations',
  tts: 'audio plays',
  stt: 'voice notes',
};

/** Per-instance demo counters, backing up the signed HttpOnly cookie. */
const instanceDemoUsage = new Map<string, { day: string; counts: Record<AiUsageKind, number> }>();

interface DemoCounter {
  day: string;
  counts: Record<AiUsageKind, number>;
}

function emptyCounter(day: string): DemoCounter {
  return { day, counts: { recommend: 0, tts: 0, stt: 0 } };
}

function usageSecret(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const password = process.env.DEMO_PASSWORD?.trim();
  if (!url || !password) return null;
  return `readloop-ai-usage:${url}:${password}`;
}

function sign(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('hex');
}

function currentDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function secondsUntilNextUtcDay(): number {
  const now = Date.now();
  const nextMidnight = Math.floor(now / DAY_MS) * DAY_MS + DAY_MS;
  return Math.max(1, Math.ceil((nextMidnight - now) / 1000));
}

async function readDemoCounter(secret: string): Promise<DemoCounter> {
  const day = currentDay();
  const fallback = (): DemoCounter => emptyCounter(day);
  const raw = (await cookies()).get(AI_USAGE_COOKIE)?.value;
  if (!raw) return fallback();

  const parts = raw.split('.');
  if (parts.length !== 3) return fallback();
  const [cookieDay, encoded, signature] = parts;
  if (!cookieDay || !encoded || !signature) return fallback();
  if (cookieDay !== day) return fallback();

  const expected = sign(`${cookieDay}.${encoded}`, secret);
  if (signature.length !== expected.length) return fallback();
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return fallback();

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return fallback();
  }
  if (!parsed || typeof parsed !== 'object') return fallback();
  const counts = (parsed as { counts?: unknown }).counts;
  if (!counts || typeof counts !== 'object') return fallback();

  const record = counts as Record<string, unknown>;
  const counter = emptyCounter(day);
  for (const kind of AI_USAGE_KINDS) {
    const value = record[kind];
    counter.counts[kind] = Number.isInteger(value) && (value as number) >= 0 ? (value as number) : 0;
  }
  return counter;
}

async function writeDemoCounter(counter: DemoCounter): Promise<void> {
  const secret = usageSecret();
  if (!secret) return;
  const encoded = Buffer.from(JSON.stringify({ counts: counter.counts }), 'utf8').toString('base64url');
  const payload = `${counter.day}.${encoded}`;
  (await cookies()).set(AI_USAGE_COOKIE, `${payload}.${sign(payload, secret)}`, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: secondsUntilNextUtcDay(),
  });
}

function instanceCounter(userId: string): DemoCounter {
  const day = currentDay();
  const existing = instanceDemoUsage.get(userId);
  if (!existing || existing.day !== day) {
    const fresh = emptyCounter(day);
    instanceDemoUsage.set(userId, fresh);
    return fresh;
  }
  return existing;
}

export interface AiUsageReservation {
  release: () => Promise<void>;
}

/** Friendly 429 response for AI usage caps. */
function capError(kind: AiUsageKind, cap: number, retryAfterSeconds: number, demo: boolean) {
  return jsonError(
    429,
    'rate_limited',
    `${demo ? 'The shared demo account' : 'You'} can use up to ${cap} ${KIND_LABELS[kind]} per day. Try again in about ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minute${Math.max(1, Math.ceil(retryAfterSeconds / 60)) === 1 ? '' : 's'}.`,
    { retryAfterSeconds },
    { 'Retry-After': String(retryAfterSeconds) },
  );
}

/**
 * Atomically reserves one AI usage slot. Returns a release() to call if the
 * upstream call fails before delivering a result.
 */
export async function reserveAiUsage(
  kind: AiUsageKind,
  user: User,
): Promise<{ ok: true; reservation: AiUsageReservation } | { ok: false; response: NextResponse }> {
  const demo = isDemoUser(user);
  const secret = demo ? usageSecret() : null;
  const demoCounter = demo
    ? secret
      ? await readDemoCounter(secret)
      : instanceCounter(user.id)
    : null;
  const instCounter = demo ? instanceCounter(user.id) : null;

  if (demo && demoCounter && instCounter) {
    const cap = DEMO_AI_DAILY_CAPS[kind];
    const count = Math.max(demoCounter.counts[kind], instCounter.counts[kind]);
    if (count >= cap) {
      return {
        ok: false,
        response: capError(kind, cap, secondsUntilNextUtcDay(), true),
      };
    }
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('reserve_ai_usage', { p_kind: kind });
  if (error || !data || data.length === 0) {
    return {
      ok: false,
      response: jsonError(
        503,
        'server_error',
        'AI usage limits are not set up yet. Please apply supabase/migrations/002_ai_usage.sql and try again.',
      ),
    };
  }

  const row = data[0] as { allowed: boolean; reservation_id: string | null; retry_after_seconds: number };
  if (!row.allowed) {
    return {
      ok: false,
      response: capError(kind, AI_DAILY_CAPS[kind], row.retry_after_seconds ?? 60, false),
    };
  }

  const reservationId = row.reservation_id;
  if (demoCounter && instCounter) {
    demoCounter.counts[kind] += 1;
    instCounter.counts[kind] = demoCounter.counts[kind];
    try {
      await writeDemoCounter(demoCounter);
    } catch {
      // Never fail a reservation due to a cookie write error.
    }
  }

  return {
    ok: true,
    reservation: {
      release: async () => {
        if (reservationId) {
          await supabase.rpc('release_ai_usage', { p_reservation_id: reservationId });
        }
        if (demoCounter && instCounter) {
          demoCounter.counts[kind] = Math.max(0, demoCounter.counts[kind] - 1);
          instCounter.counts[kind] = demoCounter.counts[kind];
          try {
            await writeDemoCounter(demoCounter);
          } catch {
            // Ignore cookie errors on release.
          }
        }
      },
    },
  };
}

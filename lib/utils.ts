import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Tailwind-aware className merge (shadcn/ui convention). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ---------------------------------------------------------------------------
// Dates (always stored in UTC, displayed in a supplied IANA time zone)
// ---------------------------------------------------------------------------

export function isValidTimeZone(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** "23 Dec 2026" */
export function formatShortDate(iso: string | Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone,
  }).format(new Date(iso));
}

/** "Wednesday, 23 December 2026" */
export function formatLongDate(date: Date | string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(new Date(date));
}

/** "23 Dec 2026, 6:30 pm" */
export function formatDateTime(iso: string | Date, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso));
}

function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(
    map.year ?? 1970,
    (map.month ?? 1) - 1,
    map.day ?? 1,
    map.hour ?? 0,
    map.minute ?? 0,
    map.second ?? 0,
  );
  return asUtc - date.getTime();
}

/**
 * Returns the UTC instant at which "today" started in the given IANA time zone.
 * Used only for display counters such as "done today".
 */
export function startOfTodayInTimeZone(timeZone: string, now: Date = new Date()): Date {
  const tz = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  const wallMidnight = Date.UTC(map.year ?? 1970, (map.month ?? 1) - 1, map.day ?? 1, 0, 0, 0);
  let offset = timeZoneOffsetMs(new Date(wallMidnight), tz);
  let instant = wallMidnight - offset;
  // Second pass handles zones where the offset changes at midnight (DST).
  offset = timeZoneOffsetMs(new Date(instant), tz);
  instant = wallMidnight - offset;
  return new Date(instant);
}

/**
 * Only allow same-origin relative paths as post-login redirect targets.
 */
export function sanitizeRedirectPath(value: string | null | undefined, fallback = '/today'): string {
  if (!value) return fallback;
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return fallback;
  if (value.startsWith('/login') || value.startsWith('/signup') || value.startsWith('/auth')) {
    return fallback;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Retention colours
// ---------------------------------------------------------------------------

export interface RetentionColor {
  hex: string;
  textClass: string;
  bgClass: string;
  borderClass: string;
}

/** 80%+ green, 50-79% amber, below 50% red. */
export function retentionColor(percent: number | null): RetentionColor {
  if (percent === null) {
    return {
      hex: '#9A9AA2',
      textClass: 'text-muted-foreground',
      bgClass: 'bg-white/5',
      borderClass: 'border-white/10',
    };
  }
  if (percent >= 80) {
    return {
      hex: '#34D399',
      textClass: 'text-success',
      bgClass: 'bg-success/10',
      borderClass: 'border-success/30',
    };
  }
  if (percent >= 50) {
    return {
      hex: '#FBBF24',
      textClass: 'text-warning',
      bgClass: 'bg-warning/10',
      borderClass: 'border-warning/30',
    };
  }
  return {
    hex: '#F87171',
    textClass: 'text-danger',
    bgClass: 'bg-danger/10',
    borderClass: 'border-danger/30',
  };
}

// ---------------------------------------------------------------------------
// Covers
// ---------------------------------------------------------------------------

const COVER_GRADIENTS = [
  'linear-gradient(140deg, #0B3B43 0%, #125E6B 55%, #20B8CD 100%)',
  'linear-gradient(140deg, #102A43 0%, #1D4E6B 55%, #38A3C9 100%)',
  'linear-gradient(140deg, #0F2E2A 0%, #14564E 55%, #2DC7A8 100%)',
  'linear-gradient(140deg, #1B2438 0%, #2C4266 55%, #4D8FD6 100%)',
  'linear-gradient(140deg, #0A2F3A 0%, #0E4A5C 50%, #1B8FA6 100%)',
  'linear-gradient(140deg, #20243A 0%, #2E3A66 55%, #5B7BD5 100%)',
];

function hashString(value: string): number {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 33) ^ value.charCodeAt(i);
  }
  return hash >>> 0;
}

/** Deterministic gradient used when a book has no cover (or it fails to load). */
export function getCoverGradient(title: string): string {
  const index = hashString(title.trim().toLowerCase()) % COVER_GRADIENTS.length;
  return COVER_GRADIENTS[index] ?? COVER_GRADIENTS[0]!;
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export function pluralize(count: number, singular: string, plural?: string): string {
  return count === 1 ? singular : (plural ?? `${singular}s`);
}

export function getDisplayName(name: string | null | undefined, email: string | null | undefined): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  const local = email?.split('@')[0];
  return local && local.length > 0 ? local : 'Reader';
}

export function getInitial(value: string): string {
  return value.trim().charAt(0).toUpperCase() || 'R';
}

export function toIsoOrNull(value: string | null | undefined): string | null {
  return value ? value : null;
}

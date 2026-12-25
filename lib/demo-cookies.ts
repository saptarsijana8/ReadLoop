/**
 * Demo-session constants and pure email matching shared by server code and
 * proxy.ts. Contains no secrets and no request-scoped APIs.
 */

export const DEMO_SESSION_COOKIE = 'readloop_demo_session';
export const DEMO_GENERATIONS_COOKIE = 'readloop_demo_gens';

/** Server-only DEMO_EMAIL, normalised to lowercase; matches the seed script's default. */
export function getDemoEmail(): string {
  return (process.env.DEMO_EMAIL?.trim() || 'demo@readloop.app').toLowerCase();
}

/** True when the email belongs to the configured shared demo account. */
export function isDemoEmail(email: string | null | undefined): boolean {
  const demoEmail = getDemoEmail();
  return Boolean(demoEmail && email && email.trim().toLowerCase() === demoEmail);
}

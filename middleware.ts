import { NextResponse, type NextRequest } from 'next/server';
import { redirectWithCookies, updateSession } from '@/lib/supabase/middleware';

const AUTH_PAGES = new Set(['/login', '/signup']);

/**
 * Protects every app route:
 *  - signed-out visitors are sent to /login (with a safe ?next= path)
 *  - signed-in visitors on /login, /signup or / are sent to /today
 * API routes and /auth/* are excluded from the matcher and authenticate
 * themselves (JSON 401 instead of a redirect).
 */
export async function middleware(request: NextRequest) {
  const { response, user } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  const isAuthPage = AUTH_PAGES.has(pathname);
  const isHome = pathname === '/';

  if (!user) {
    if (isAuthPage) return response;
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    if (!isHome) {
      url.searchParams.set('next', `${pathname}${search}`);
    }
    return redirectWithCookies(url, response);
  }

  if (isAuthPage || isHome) {
    const url = request.nextUrl.clone();
    url.pathname = '/today';
    url.search = '';
    return redirectWithCookies(url, response);
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!api|auth|_next/static|_next/image|favicon.ico|robots.txt|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};

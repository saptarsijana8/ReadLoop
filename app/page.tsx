import { redirect } from 'next/navigation';

/**
 * The middleware already redirects "/" to /today (signed in) or /login, this is
 * a fallback for clients that reach the page without the middleware.
 */
export default function HomePage() {
  redirect('/today');
}

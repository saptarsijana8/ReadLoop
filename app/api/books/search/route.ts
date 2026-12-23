import { createClient } from '@/lib/supabase/server';
import { jsonError, jsonOk, UNAUTHORIZED_MESSAGE, zodErrorResponse } from '@/lib/http';
import { searchBooks } from '@/lib/openlibrary';
import { bookSearchQuerySchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * GET /api/books/search?q=... - Open Library search (Google Books fallback when
 * GOOGLE_BOOKS_API_KEY is set). Proxied through the server for a 5s timeout,
 * consistent error handling and to keep any API key private.
 */
export async function GET(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const query = new URL(request.url).searchParams.get('q') ?? '';
  const parsed = bookSearchQuerySchema.safeParse(query);
  if (!parsed.success) {
    return zodErrorResponse(parsed.error, parsed.error.issues[0]?.message ?? 'Invalid search query.');
  }

  const result = await searchBooks(parsed.data);
  return jsonOk(result);
}

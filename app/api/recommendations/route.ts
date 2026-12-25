import { reserveAiUsage } from '@/lib/ai-usage';
import {
  jsonError,
  jsonOk,
  llmErrorResponse,
  readJsonBody,
  UNAUTHORIZED_MESSAGE,
  zodErrorResponse,
} from '@/lib/http';
import { bookKey, fetchVerifiedRecommendations } from '@/lib/recommendations';
import { createClient } from '@/lib/supabase/server';
import { recommendationRequestSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/** POST /api/recommendations - mood-based, book-search-verified recommendations. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = recommendationRequestSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const usage = await reserveAiUsage('recommend', user);
  if (!usage.ok) return usage.response;

  try {
    const { data: shelfBooks, error } = await supabase
      .from('books')
      .select('title, author')
      .eq('user_id', user.id);
    if (error) {
      await usage.reservation.release();
      return jsonError(503, 'server_error', 'Could not read your shelf right now. Please try again.');
    }

    const shelfKeys = new Set([
      ...(shelfBooks ?? []).map((book) => bookKey(book.title, book.author)),
      ...parsed.data.excluded.map((book) => bookKey(book.title, book.author)),
    ]);

    const { books, searchUnavailable } = await fetchVerifiedRecommendations(
      parsed.data,
      shelfKeys,
    );

    if (books.length === 0) {
      return jsonOk({
        books: [],
        message: searchUnavailable
          ? 'Book search is unavailable right now, so we could not verify any suggestions. Please try again shortly or pick from your shelf.'
          : "We couldn't verify any published books for that combination. Try another mood or interest, or pick from your shelf.",
      });
    }

    return jsonOk({ books });
  } catch (error) {
    await usage.reservation.release();
    return llmErrorResponse(error);
  }
}

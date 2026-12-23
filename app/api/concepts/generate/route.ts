import { createClient } from '@/lib/supabase/server';
import {
  jsonError,
  jsonOk,
  readJsonBody,
  SERVER_ERROR_MESSAGE,
  UNAUTHORIZED_MESSAGE,
  zodErrorResponse,
} from '@/lib/http';
import { generateLessonDraft, LlmError } from '@/lib/llm';
import { generateLessonSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

const MAX_GENERATIONS_PER_HOUR = 10;

/**
 * POST /api/concepts/generate { noteId }
 * Loads the note + book (ownership enforced by RLS and explicit filters), enforces
 * the per-user hourly rate limit, calls the LLM, and returns an UNSAVED draft.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;
  const parsed = generateLessonSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const { data: note, error: noteError } = await supabase
    .from('notes')
    .select('*')
    .eq('id', parsed.data.noteId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (noteError) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  if (!note) return jsonError(404, 'not_found', 'That note no longer exists.');

  const { data: book, error: bookError } = await supabase
    .from('books')
    .select('*')
    .eq('id', note.book_id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (bookError) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  if (!book) return jsonError(404, 'not_found', 'The book for this note no longer exists.');

  // ---- Rate limit: 10 generations per user per rolling hour -----------------
  // The ledger is server-managed by SECURITY DEFINER RPCs; clients cannot read
  // or delete their own reservations to bypass the limit.
  const { data: reservations, error: reserveError } =
    await supabase.rpc('reserve_lesson_generation');
  if (reserveError) {
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }
  const reservation = reservations?.[0];
  if (!reservation) {
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }

  if (!reservation.allowed) {
    const retryAfterSeconds = Math.max(1, Number(reservation.retry_after_seconds ?? 3600));
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return jsonError(
      429,
      'rate_limited',
      `You've reached the limit of ${MAX_GENERATIONS_PER_HOUR} lesson generations per hour. Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      { retryAfterSeconds },
      { 'Retry-After': String(retryAfterSeconds) },
    );
  }

  const reservationId = reservation.reservation_id;
  if (!reservationId) {
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }

  const releaseReservation = async () => {
    await supabase.rpc('release_lesson_generation', {
      p_reservation_id: reservationId,
    });
  };

  try {
    const result = await generateLessonDraft({
      bookTitle: book.title,
      bookAuthor: book.author,
      reason: book.reason,
      note: note.content,
    });

    if (result.kind === 'vague') {
      // Not a generated lesson: release the slot and let the client show the message.
      await releaseReservation();
      return jsonError(
        400,
        'notes_too_vague',
        result.message || 'Notes too vague. Add more detail.',
      );
    }

    // Success: the reservation stays and counts as one of the 10 per hour.
    return jsonOk({ draft: result.draft });
  } catch (error) {
    await releaseReservation();
    if (error instanceof LlmError) {
      if (error.kind === 'not_configured') {
        return jsonError(500, 'llm_not_configured', error.message);
      }
      if (error.kind === 'invalid_output') {
        return jsonError(502, 'llm_invalid_output', error.message);
      }
      return jsonError(502, 'llm_failed', error.message);
    }
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }
}

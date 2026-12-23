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

const HOUR_MS = 60 * 60 * 1000;
const MAX_GENERATIONS_PER_HOUR = 10;

/**
 * POST /api/concepts/generate { noteId }
 * Loads the note + book (ownership enforced by RLS and explicit filters), enforces
 * the per-user hourly rate limit, calls the LLM, and returns an UNSAVED draft.
 */
export async function POST(request: Request) {
  const supabase = createClient();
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
  // Insert a reservation first, then count the window. If this attempt pushes
  // the count over the limit it is removed again and never counted.
  const { data: reservation, error: reserveError } = await supabase
    .from('lesson_generations')
    .insert({ user_id: user.id })
    .select('id, created_at')
    .single();
  if (reserveError || !reservation) {
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }

  const releaseReservation = async () => {
    await supabase
      .from('lesson_generations')
      .delete()
      .eq('id', reservation.id)
      .eq('user_id', user.id);
  };

  const windowStartIso = new Date(Date.now() - HOUR_MS).toISOString();
  const { data: recentRows, error: recentError } = await supabase
    .from('lesson_generations')
    .select('id, created_at')
    .eq('user_id', user.id)
    .gte('created_at', windowStartIso)
    .order('created_at', { ascending: false });

  if (recentError) {
    await releaseReservation();
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }

  const recent = recentRows ?? [];
  if (recent.length > MAX_GENERATIONS_PER_HOUR) {
    await releaseReservation();
    // The oldest of the 10 most recent successes frees up a slot in an hour.
    const blockingRow = recent[MAX_GENERATIONS_PER_HOUR - 1];
    let retryAfterSeconds = 3600;
    if (blockingRow) {
      const freesAtMs = new Date(blockingRow.created_at).getTime() + HOUR_MS;
      retryAfterSeconds = Math.max(1, Math.ceil((freesAtMs - Date.now()) / 1000));
    }
    const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
    return jsonError(
      429,
      'rate_limited',
      `You've reached the limit of ${MAX_GENERATIONS_PER_HOUR} lesson generations per hour. Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`,
      { retryAfterSeconds },
      { 'Retry-After': String(retryAfterSeconds) },
    );
  }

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

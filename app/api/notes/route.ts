import { createClient } from '@/lib/supabase/server';
import {
  jsonError,
  jsonOk,
  readJsonBody,
  SERVER_ERROR_MESSAGE,
  UNAUTHORIZED_MESSAGE,
  zodErrorResponse,
} from '@/lib/http';
import { noteCreateSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/** POST /api/notes - add a note to a book owned by the signed-in user. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = noteCreateSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const input = parsed.data;

  // RLS also hides other users' books; this check gives a clear 404.
  const { data: book, error: bookError } = await supabase
    .from('books')
    .select('id')
    .eq('id', input.bookId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (bookError) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  if (!book) return jsonError(404, 'not_found', 'Book not found.');

  const { data: note, error } = await supabase
    .from('notes')
    .insert({
      user_id: user.id,
      book_id: input.bookId,
      content: input.content,
      reference: input.reference,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23514' || error.code === '23502') {
      return jsonError(400, 'bad_request', 'The note is invalid. Check the text and try again.');
    }
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }

  return jsonOk({ note }, 201);
}

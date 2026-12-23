import { createClient } from '@/lib/supabase/server';
import {
  jsonError,
  jsonOk,
  readJsonBody,
  SERVER_ERROR_MESSAGE,
  UNAUTHORIZED_MESSAGE,
  zodErrorResponse,
} from '@/lib/http';
import { bookCreateSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/** POST /api/books - add a book to the signed-in user's shelf. */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = bookCreateSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const input = parsed.data;

  const { data: book, error } = await supabase
    .from('books')
    .insert({
      user_id: user.id,
      title: input.title,
      author: input.author,
      status: input.status,
      reason: input.reason,
      cover_url: input.coverUrl ?? null,
      external_id: input.externalId ?? null,
    })
    .select('*')
    .single();

  if (error) {
    if (error.code === '23505') {
      return jsonError(
        409,
        'duplicate_book',
        `You already have "${input.title}" by ${input.author} on your shelf.`,
      );
    }
    if (error.code === '23514' || error.code === '23502' || error.code === '22P02') {
      return jsonError(
        400,
        'bad_request',
        'Some book details are invalid. Please check the form and try again.',
      );
    }
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }

  return jsonOk({ book }, 201);
}

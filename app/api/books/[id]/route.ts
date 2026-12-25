import { assertNotDemoUser } from '@/lib/demo';
import { createClient } from '@/lib/supabase/server';
import {
  jsonError,
  jsonOk,
  readJsonBody,
  SERVER_ERROR_MESSAGE,
  UNAUTHORIZED_MESSAGE,
  zodErrorResponse,
} from '@/lib/http';
import { isUuid } from '@/lib/rpc-errors';
import { bookUpdateSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** PATCH /api/books/[id] - update reading status and/or the reason. */
export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
  if (!isUuid(id)) return jsonError(400, 'bad_request', 'Invalid book id.');

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = bookUpdateSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const updates: { status?: typeof parsed.data.status; reason?: string } = {};
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.reason !== undefined) updates.reason = parsed.data.reason;

  const { data: book, error } = await supabase
    .from('books')
    .update(updates)
    .eq('id', id)
    .eq('user_id', user.id)
    .select('*')
    .maybeSingle();

  if (error) {
    if (error.code === '23514' || error.code === '23502') {
      return jsonError(400, 'bad_request', 'Some book details are invalid. Please check and try again.');
    }
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }
  if (!book) return jsonError(404, 'not_found', 'Book not found.');

  return jsonOk({ book });
}

/** DELETE /api/books/[id] - removes the book, its notes, lessons and reviews. */
export async function DELETE(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
  const demoBlock = assertNotDemoUser(user);
  if (demoBlock) return demoBlock;
  if (!isUuid(id)) return jsonError(400, 'bad_request', 'Invalid book id.');

  const { data: deleted, error } = await supabase
    .from('books')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id');

  if (error) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  if (!deleted || deleted.length === 0) return jsonError(404, 'not_found', 'Book not found.');

  return jsonOk({ deleted: true });
}

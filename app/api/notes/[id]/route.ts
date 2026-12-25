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
import { noteUpdateSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

/** PATCH /api/notes/[id] - edit a note's text and optional chapter/page. */
export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
  if (!isUuid(id)) return jsonError(400, 'bad_request', 'Invalid note id.');

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = noteUpdateSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const { data: note, error } = await supabase
    .from('notes')
    .update({
      content: parsed.data.content,
      reference: parsed.data.reference,
    })
    .eq('id', id)
    .eq('user_id', user.id)
    .select('*')
    .maybeSingle();

  if (error) {
    if (error.code === '23514' || error.code === '23502') {
      return jsonError(400, 'bad_request', 'The note is invalid. Check the text and try again.');
    }
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }
  if (!note) return jsonError(404, 'not_found', 'Note not found.');

  return jsonOk({ note });
}

/** DELETE /api/notes/[id] - delete a note (lessons made from it are kept). */
export async function DELETE(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
  const demoBlock = assertNotDemoUser(user);
  if (demoBlock) return demoBlock;
  if (!isUuid(id)) return jsonError(400, 'bad_request', 'Invalid note id.');

  const { data: deleted, error } = await supabase
    .from('notes')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id');

  if (error) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  if (!deleted || deleted.length === 0) return jsonError(404, 'not_found', 'Note not found.');

  return jsonOk({ deleted: true });
}

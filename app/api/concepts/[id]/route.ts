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
import { conceptDraftSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: Promise<{ id: string }>;
}

const strictDraftSchema = conceptDraftSchema.strict();

/**
 * PATCH /api/concepts/[id] - update a saved lesson in place (text and quiz).
 * Ownership is enforced by the explicit user_id filter plus RLS. Existing
 * reviews keep their schedule and past results; pending reviews use the new quiz.
 */
export async function PATCH(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
  if (!isUuid(id)) return jsonError(400, 'bad_request', 'Invalid lesson id.');

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = strictDraftSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const input = parsed.data;

  const { data: concept, error } = await supabase
    .from('concepts')
    .update({
      title: input.conceptTitle,
      main_idea: input.mainIdea,
      why_it_matters: input.whyItMatters,
      example: input.example,
      practical_tip: input.practicalTip,
      quiz_question: input.quiz.question,
      quiz_options: input.quiz.options,
      quiz_correct_index: input.quiz.correctIndex,
      quiz_explanation: input.quiz.explanation,
    })
    .eq('id', id)
    .eq('user_id', user.id)
    .select('*')
    .maybeSingle();

  if (error) {
    if (error.code === '23514' || error.code === '23502' || error.code === '22P02') {
      return jsonError(
        400,
        'bad_request',
        'Some lesson details are invalid. Please check the slides and try again.',
      );
    }
    return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }
  if (!concept) return jsonError(404, 'not_found', 'Lesson not found.');

  return jsonOk({ concept });
}

/** DELETE /api/concepts/[id] - removes a lesson and its reviews. Notes are kept. */
export async function DELETE(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
  const demoBlock = assertNotDemoUser(user);
  if (demoBlock) return demoBlock;
  if (!isUuid(id)) return jsonError(400, 'bad_request', 'Invalid lesson id.');

  const { data: deleted, error } = await supabase
    .from('concepts')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id');

  if (error) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  if (!deleted || deleted.length === 0) return jsonError(404, 'not_found', 'Lesson not found.');

  return jsonOk({ deleted: true });
}

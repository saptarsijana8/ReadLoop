import { createClient } from '@/lib/supabase/server';
import {
  jsonError,
  jsonOk,
  readJsonBody,
  SERVER_ERROR_MESSAGE,
  UNAUTHORIZED_MESSAGE,
  zodErrorResponse,
} from '@/lib/http';
import { databaseErrorResponse } from '@/lib/rpc-errors';
import { saveConceptSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/concepts - save a generated/edited lesson.
 * Validates the whole draft with Zod, then calls create_concept_with_reviews,
 * which inserts the concept and its three reviews (Day 1, 7, 30) atomically.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = saveConceptSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const input = parsed.data;

  const { data: conceptId, error } = await supabase.rpc('create_concept_with_reviews', {
    p_book_id: input.bookId,
    p_note_id: input.noteId,
    p_title: input.conceptTitle,
    p_main_idea: input.mainIdea,
    p_why_it_matters: input.whyItMatters,
    p_example: input.example,
    p_practical_tip: input.practicalTip,
    p_quiz_question: input.quiz.question,
    p_quiz_options: input.quiz.options,
    p_quiz_correct_index: input.quiz.correctIndex,
    p_quiz_explanation: input.quiz.explanation,
  });

  if (error) return databaseErrorResponse(error);
  if (!conceptId) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);

  return jsonOk({ conceptId }, 201);
}

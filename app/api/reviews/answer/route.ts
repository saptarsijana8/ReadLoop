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
import { answerReviewSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * POST /api/reviews/answer { reviewId, selectedIndex }
 * The client only sends which option was chosen. answer_review computes
 * is_correct on the server from the stored answer key, rejects a second answer
 * and returns the verdict, correct option and explanation.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);

  const body = await readJsonBody(request);
  if (!body.ok) return body.response;

  const parsed = answerReviewSchema.safeParse(body.data);
  if (!parsed.success) return zodErrorResponse(parsed.error);

  const { data, error } = await supabase.rpc('answer_review', {
    p_review_id: parsed.data.reviewId,
    p_selected_index: parsed.data.selectedIndex,
  });

  if (error) return databaseErrorResponse(error);

  const verdict = data?.[0];
  if (!verdict) return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);

  return jsonOk({
    isCorrect: verdict.is_correct,
    correctIndex: verdict.correct_index,
    explanation: verdict.explanation,
  });
}

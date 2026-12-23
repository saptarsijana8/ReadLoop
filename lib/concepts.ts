import { z } from 'zod';
import { conceptDraftSchema, type ConceptDraft } from '@/lib/validation';
import type { ConceptRow, Json, ReviewRow } from '@/types/database';

const quizOptionsTupleSchema = z.tuple([z.string(), z.string(), z.string(), z.string()]);

/** Safely reads the jsonb quiz_options column: exactly four strings or null. */
export function parseQuizOptions(value: Json): [string, string, string, string] | null {
  const parsed = quizOptionsTupleSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Converts a stored concept row into the same draft shape the generator returns. */
export function conceptRowToDraft(concept: ConceptRow): ConceptDraft | null {
  const parsed = conceptDraftSchema.safeParse({
    conceptTitle: concept.title,
    mainIdea: concept.main_idea,
    whyItMatters: concept.why_it_matters,
    example: concept.example,
    practicalTip: concept.practical_tip,
    quiz: {
      question: concept.quiz_question,
      options: concept.quiz_options,
      correctIndex: concept.quiz_correct_index,
      explanation: concept.quiz_explanation,
    },
  });
  return parsed.success ? parsed.data : null;
}

export type ReviewDotStatus = 'pending' | 'due' | 'correct' | 'wrong';

/** pending = not due yet, due = due and unanswered, correct/wrong = answered. */
export function getReviewDotStatus(review: ReviewRow, nowMs: number): ReviewDotStatus {
  if (review.answered_at) return review.is_correct ? 'correct' : 'wrong';
  return new Date(review.due_at).getTime() <= nowMs ? 'due' : 'pending';
}

export const REVIEW_DOT_LABELS: Record<ReviewDotStatus, string> = {
  pending: 'Pending',
  due: 'Due now',
  correct: 'Correct',
  wrong: 'Wrong',
};

/** Normalises stored reviews into a stable Day 1 / Day 7 / Day 30 order. */
export function sortReviewsByInterval(reviews: ReviewRow[]): ReviewRow[] {
  return [...reviews].sort((a, b) => a.interval_days - b.interval_days);
}

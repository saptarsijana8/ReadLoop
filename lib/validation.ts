import { z } from 'zod';
import { lessonLanguageSchema } from '@/lib/languages';
import type { BookStatus } from '@/types/database';

// ---------------------------------------------------------------------------
// Shared constants
// ---------------------------------------------------------------------------

export const BOOK_STATUSES = ['want_to_read', 'reading', 'finished'] as const;

export const STATUS_LABELS: Record<BookStatus, string> = {
  want_to_read: 'Want to read',
  reading: 'Reading',
  finished: 'Finished',
};

export const REVIEW_INTERVALS = [1, 7, 30] as const;

export const LIMITS = {
  title: 200,
  author: 160,
  reason: 200,
  note: 8000,
  reference: 120,
  searchQuery: 100,
} as const;

// ---------------------------------------------------------------------------
// API error envelope (shared by client and server)
// ---------------------------------------------------------------------------

export const API_ERROR_CODES = [
  'bad_request',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'duplicate_book',
  'already_answered',
  'notes_too_vague',
  'rate_limited',
  'llm_failed',
  'llm_invalid_output',
  'llm_not_configured',
  'search_unavailable',
  'server_error',
  'network_error',
  'invalid_response',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const apiErrorBodySchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODES),
    message: z.string(),
    fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
    retryAfterSeconds: z.number().int().nonnegative().optional(),
  }),
});

export type ApiErrorInfo = z.infer<typeof apiErrorBodySchema>['error'];

// ---------------------------------------------------------------------------
// Field helpers
// ---------------------------------------------------------------------------

function requiredText(label: string, max: number) {
  return z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be ${max} characters or fewer.`);
}

const emailSchema = z
  .string({ error: 'Email is required.' })
  .trim()
  .min(1, 'Email is required.')
  .max(254, 'Email is too long.')
  .email('Enter a valid email address.');

const passwordSchema = z
  .string({ error: 'Password is required.' })
  .min(1, 'Password is required.')
  .min(8, 'Password must be at least 8 characters.')
  .max(72, 'Password must be 72 characters or fewer.');

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export const signupSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

export type LoginInput = z.infer<typeof loginSchema>;
export type SignupInput = z.infer<typeof signupSchema>;

// ---------------------------------------------------------------------------
// Books
// ---------------------------------------------------------------------------

export const bookStatusSchema = z.enum(
  ['want_to_read', 'reading', 'finished'],
  { error: 'Choose a valid reading status.' },
);

export const bookCreateSchema = z.object({
  title: requiredText('Title', LIMITS.title),
  author: requiredText('Author', LIMITS.author),
  status: bookStatusSchema.default('want_to_read'),
  reason: requiredText('Reason', LIMITS.reason),
  coverUrl: z
    .string()
    .trim()
    .max(500, 'Cover URL is too long.')
    .url('Cover URL is not valid.')
    .refine((value) => value.startsWith('https://'), 'Cover URL must use https.')
    .nullable()
    .optional(),
  externalId: z.string().trim().max(200, 'External id is too long.').nullable().optional(),
});

export type BookCreateInput = z.infer<typeof bookCreateSchema>;

export const bookUpdateSchema = z
  .object({
    status: bookStatusSchema.optional(),
    reason: requiredText('Reason', LIMITS.reason).optional(),
  })
  .refine((value) => value.status !== undefined || value.reason !== undefined, {
    message: 'Nothing to update.',
    path: ['status'],
  });

export type BookUpdateInput = z.infer<typeof bookUpdateSchema>;

export const bookSearchQuerySchema = z
  .string({ error: 'Type something to search for.' })
  .trim()
  .min(2, 'Type at least 2 characters to search.')
  .max(LIMITS.searchQuery, `Search text must be ${LIMITS.searchQuery} characters or fewer.`);

export const bookSearchResultSchema = z.object({
  externalId: z.string().nullable(),
  title: z.string(),
  author: z.string(),
  year: z.number().int().nullable(),
  coverUrl: z.string().nullable(),
  source: z.enum(['openlibrary', 'google']),
});

export type BookSearchResult = z.infer<typeof bookSearchResultSchema>;

export const bookSearchResponseSchema = z.object({
  results: z.array(bookSearchResultSchema),
  unavailable: z.boolean(),
  message: z.string().optional(),
});

export type BookSearchResponse = z.infer<typeof bookSearchResponseSchema>;

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export const noteContentSchema = requiredText('Note', LIMITS.note);
export const noteReferenceSchema = z
  .string()
  .trim()
  .max(LIMITS.reference, `Chapter or page must be ${LIMITS.reference} characters or fewer.`)
  .nullable()
  .optional()
  .transform((value) => (value ? value : null));

export const noteCreateSchema = z.object({
  bookId: z.string().uuid('Invalid book id.'),
  content: noteContentSchema,
  reference: noteReferenceSchema,
});

export const noteUpdateSchema = z.object({
  content: noteContentSchema,
  reference: noteReferenceSchema,
});

export type NoteCreateInput = z.infer<typeof noteCreateSchema>;
export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>;

// ---------------------------------------------------------------------------
// Lessons / concepts
// ---------------------------------------------------------------------------

const quizOptionSchema = z
  .string({ error: 'Every quiz option needs text.' })
  .trim()
  .min(1, 'Every quiz option needs text.')
  .max(300, 'Quiz options must be 300 characters or fewer.');

function addDuplicateOptionIssue(options: string[], ctx: z.RefinementCtx) {
  const normalized = options.map((option) => option.toLowerCase());
  if (new Set(normalized).size !== options.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['options'],
      message: 'All four quiz options must be different.',
    });
  }
}

export const conceptDraftSchema = z.object({
  conceptTitle: requiredText('Lesson title', 200),
  mainIdea: requiredText('Main idea', 4000),
  whyItMatters: requiredText('Why it matters', 4000),
  example: requiredText('Example', 4000),
  practicalTip: requiredText('Practical tip', 4000),
  quiz: z
    .object({
      question: requiredText('Quiz question', 1000),
      options: z.tuple([quizOptionSchema, quizOptionSchema, quizOptionSchema, quizOptionSchema]),
      correctIndex: z
        .number({ error: 'Choose which option is correct.' })
        .int('Choose a correct answer between 0 and 3.')
        .min(0, 'Choose a correct answer between 0 and 3.')
        .max(3, 'Choose a correct answer between 0 and 3.'),
      explanation: requiredText('Explanation', 2000),
    })
    .superRefine((quiz, ctx) => addDuplicateOptionIssue(quiz.options, ctx)),
});

export type ConceptDraft = z.infer<typeof conceptDraftSchema>;

/** Shape the LLM is instructed to return (snake_case, nested under "slides"). */
export const llmLessonSchema = z.object({
  concept_title: requiredText('Lesson title', 200),
  slides: z.object({
    main_idea: requiredText('Main idea', 4000),
    why_it_matters: requiredText('Why it matters', 4000),
    example: requiredText('Example', 4000),
    practical_tip: requiredText('Practical tip', 4000),
    quiz: z
      .object({
        question: requiredText('Quiz question', 1000),
        options: z.tuple([quizOptionSchema, quizOptionSchema, quizOptionSchema, quizOptionSchema]),
        correct_index: z.number().int().min(0).max(3),
        explanation: requiredText('Explanation', 2000),
      })
      .superRefine((quiz, ctx) => addDuplicateOptionIssue(quiz.options, ctx)),
  }),
});

export const llmErrorSchema = z.object({
  error: z.string().trim().min(1).max(1000),
});

export const generateLessonSchema = z.object({
  noteId: z.string().uuid('Invalid note id.'),
});

export const saveConceptSchema = conceptDraftSchema
  .extend({
    bookId: z.string().uuid('Invalid book id.'),
    noteId: z.string().uuid('Invalid note id.').nullable(),
  })
  .strict();

export type SaveConceptInput = z.infer<typeof saveConceptSchema>;

export const generateLessonResponseSchema = z.object({
  draft: conceptDraftSchema,
});

export const saveConceptResponseSchema = z.object({
  conceptId: z.string().uuid(),
});

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

// .strict() rejects unexpected keys such as is_correct: the client only ever
// sends which option was selected.
export const answerReviewSchema = z
  .object({
    reviewId: z.string().uuid('Invalid review id.'),
    selectedIndex: z
      .number({ error: 'Choose an answer first.' })
      .int('Choose an answer between 0 and 3.')
      .min(0, 'Choose an answer between 0 and 3.')
      .max(3, 'Choose an answer between 0 and 3.'),
  })
  .strict();

export type AnswerReviewInput = z.infer<typeof answerReviewSchema>;

export const answerReviewResponseSchema = z.object({
  isCorrect: z.boolean(),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string(),
});

export type AnswerReviewResponse = z.infer<typeof answerReviewResponseSchema>;

// ---------------------------------------------------------------------------
// Discover / recommendations
// ---------------------------------------------------------------------------

export const RECOMMENDATION_MOODS = [
  'tired',
  'curious',
  'stressed',
  'motivated',
  'adventurous',
  'reflective',
] as const;

export const RECOMMENDATION_MOOD_LABELS: Record<(typeof RECOMMENDATION_MOODS)[number], string> = {
  tired: 'Tired',
  curious: 'Curious',
  stressed: 'Stressed',
  motivated: 'Motivated',
  adventurous: 'Adventurous',
  reflective: 'Reflective',
};

export const RECOMMENDATION_INTERESTS = [
  'fiction',
  'history',
  'science',
  'philosophy',
  'self-growth',
  'biography',
  'mystery',
  'poetry',
  'technology',
  'travel',
  'economics',
  'spirituality',
] as const;

export const RECOMMENDATION_INTEREST_LABELS: Record<
  (typeof RECOMMENDATION_INTERESTS)[number],
  string
> = {
  fiction: 'Fiction',
  history: 'History',
  science: 'Science',
  philosophy: 'Philosophy',
  'self-growth': 'Self-growth',
  biography: 'Biography',
  mystery: 'Mystery',
  poetry: 'Poetry',
  technology: 'Technology',
  travel: 'Travel',
  economics: 'Economics',
  spirituality: 'Spirituality',
};

export type RecommendationMood = (typeof RECOMMENDATION_MOODS)[number];
export type RecommendationInterest = (typeof RECOMMENDATION_INTERESTS)[number];

export const MINUTES_PER_DAY = [5, 15, 30] as const;

export const recommendationRequestSchema = z.object({
  mood: z.enum(RECOMMENDATION_MOODS, { error: 'Choose a mood.' }),
  interests: z
    .array(z.enum(RECOMMENDATION_INTERESTS), { error: 'Choose 1 to 3 interests.' })
    .min(1, 'Choose at least 1 interest.')
    .max(3, 'Choose at most 3 interests.')
    .refine((values) => new Set(values).size === values.length, 'Choose distinct interests.'),
  minutesPerDay: z.union(
    [z.literal(5), z.literal(15), z.literal(30)],
    { error: 'Choose 5, 15 or 30 minutes per day.' },
  ),
  language: lessonLanguageSchema.default('en'),
  freeText: z
    .string({ error: 'Preferences must be text.' })
    .trim()
    .max(300, 'Preferences must be 300 characters or fewer.')
    .optional()
    .default(''),
  excluded: z
    .array(
      z.object({
        title: requiredText('Title', 200),
        author: requiredText('Author', 160),
      }),
    )
    .max(10)
    .optional()
    .default([]),
});

export type RecommendationRequest = z.infer<typeof recommendationRequestSchema>;

export const llmRecommendationsSchema = z.object({
  books: z
    .array(
      z.object({
        title: requiredText('Title', 200),
        author: requiredText('Author', 160),
        why: requiredText('Why', 600),
        taste: requiredText('Taste', 1200),
      }),
    )
    .min(1)
    .max(8),
});

export const recommendationSchema = bookSearchResultSchema.extend({
  why: z.string(),
  taste: z.string(),
});

export type Recommendation = z.infer<typeof recommendationSchema>;

export const recommendationResponseSchema = z.object({
  books: z.array(recommendationSchema).max(3),
  message: z.string().optional(),
});

export const shelfPickRequestSchema = z.object({
  mood: z.enum(RECOMMENDATION_MOODS, { error: 'Choose a mood.' }),
  language: lessonLanguageSchema.default('en'),
});

export const shelfPickSchema = z.object({
  book_id: z.string().uuid(),
  why: z.string().trim().min(1).max(600),
});

export const shelfPickResponseSchema = z.object({
  book: z
    .object({
      id: z.string().uuid(),
      title: z.string(),
      author: z.string(),
      reason: z.string(),
      why: z.string(),
    })
    .nullable(),
  message: z.string().optional(),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Flattens a ZodError into { fieldPath: [messages] } for API responses. */
export function fieldErrorsFromZod(error: z.ZodError): Record<string, string[]> {
  const flattened = error.flatten();
  const result: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(flattened.fieldErrors) as [string, string[]][]) {
    if (messages && messages.length > 0) result[key] = messages;
  }
  if (error.issues.some((issue) => issue.path.length === 0) && flattened.formErrors.length > 0) {
    result._form = flattened.formErrors;
  }
  return result;
}

/** First readable message for a field, falling back to a generic message. */
export function firstFieldError(
  fieldErrors: Record<string, string[]> | undefined,
  field: string,
): string | undefined {
  return fieldErrors?.[field]?.[0];
}

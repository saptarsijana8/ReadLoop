import 'server-only';

import { z } from 'zod';
import {
  llmErrorSchema,
  llmLessonSchema,
  type ConceptDraft,
} from '@/lib/validation';

/** Exact system prompt required by the product spec. */
export const LESSON_SYSTEM_PROMPT = `You are a learning-design assistant inside a reading app. You turn a reader's notes from a book into one short, memorable concept lesson of exactly five slides. Each slide takes about one minute to read.
Rules:
- Use ONLY the concept in the notes provided. Do not add facts about the book that the notes do not support. If the notes are too vague to build a lesson, return {"error": "Notes too vague. Add more detail."}.
- Write in plain, simple English at a high-school reading level.
- Keep each slide to 40-70 words, except the quiz.
- Be concrete. Avoid filler.
- The example must be a realistic everyday situation, preferably relevant to a student in India.
- The practical tip must be one specific action doable today in under 10 minutes.
- The quiz is one multiple-choice question with 4 plausible options and exactly one correct answer. It must test understanding, not word-for-word recall.
Output ONLY valid JSON: {"concept_title": "...", "slides": {"main_idea": "...", "why_it_matters": "...", "example": "...", "practical_tip": "...", "quiz": {"question": "...", "options": ["...","...","...","..."], "correct_index": 0, "explanation": "..."}}}`;

export interface LessonPromptInput {
  bookTitle: string;
  bookAuthor: string;
  reason: string;
  note: string;
}

export function buildLessonUserMessage(input: LessonPromptInput): string {
  return `Book: ${input.bookTitle} by ${input.bookAuthor}\nWhy the reader is reading it: ${input.reason}\n\nReader's notes:\n${input.note}\n\nCreate the five-slide concept lesson.`;
}

type QuizOptions = [string, string, string, string];

/**
 * Fisher-Yates shuffle of the four quiz options. Tracks option identity via an
 * index permutation so the correct answer stays correct at its new position.
 */
export function shuffleQuizOptions<T extends { options: QuizOptions; correctIndex: number }>(
  quiz: T,
  rng: () => number = Math.random,
): T {
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const current = order[i]!;
    order[i] = order[j]!;
    order[j] = current;
  }

  const original = quiz.options;
  const shuffled = order.map((index) => original[index]!) as QuizOptions;
  const correctIndex = order.indexOf(quiz.correctIndex);
  if (correctIndex === -1) return quiz;

  return { ...quiz, options: shuffled, correctIndex };
}

export type ParsedLesson =
  | { kind: 'lesson'; draft: ConceptDraft }
  | { kind: 'vague'; message: string }
  | { kind: 'invalid'; reason: string };

function extractJsonObject(content: string): string {
  let text = content.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text);
  if (fenced?.[1]) text = fenced[1].trim();
  if (!text.startsWith('{')) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) text = text.slice(start, end + 1);
  }
  return text;
}

/**
 * Parses raw LLM text into a validated draft. Valid JSON that is not a lesson
 * and not {"error": "..."} is treated as invalid (and triggers the retry).
 */
export function parseLessonContent(
  content: string,
  rng: () => number = Math.random,
): ParsedLesson {
  let json: unknown;
  try {
    json = JSON.parse(extractJsonObject(content));
  } catch {
    return { kind: 'invalid', reason: 'Response was not valid JSON.' };
  }

  const vague = llmErrorSchema.safeParse(json);
  if (vague.success) {
    return { kind: 'vague', message: vague.data.error };
  }

  const parsed = llmLessonSchema.safeParse(json);
  if (!parsed.success) {
    return {
      kind: 'invalid',
      reason: parsed.error.issues[0]?.message ?? 'Response did not match the lesson format.',
    };
  }

  const { concept_title, slides } = parsed.data;
  const draft: ConceptDraft = {
    conceptTitle: concept_title,
    mainIdea: slides.main_idea,
    whyItMatters: slides.why_it_matters,
    example: slides.example,
    practicalTip: slides.practical_tip,
    quiz: shuffleQuizOptions(
      {
        question: slides.quiz.question,
        options: slides.quiz.options,
        correctIndex: slides.quiz.correct_index,
        explanation: slides.quiz.explanation,
      },
      rng,
    ),
  };

  return { kind: 'lesson', draft };
}

// ---------------------------------------------------------------------------
// Chat completions call
// ---------------------------------------------------------------------------

export type LlmErrorKind =
  | 'not_configured'
  | 'upstream'
  | 'no_credits'
  | 'bad_key'
  | 'rate_limited'
  | 'timeout'
  | 'invalid_output';

export class LlmError extends Error {
  readonly kind: LlmErrorKind;

  constructor(kind: LlmErrorKind, message: string) {
    super(message);
    this.name = 'LlmError';
    this.kind = kind;
  }
}

interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

function readLlmConfig(): LlmConfig | null {
  const apiKey = process.env.LLM_API_KEY?.trim();
  const baseUrl = process.env.LLM_BASE_URL?.trim();
  const model = process.env.LLM_MODEL?.trim();
  if (!apiKey || !baseUrl || !model) return null;
  return { apiKey, baseUrl, model };
}

export function isLlmConfigured(): boolean {
  return readLlmConfig() !== null;
}

function chatCompletionsUrl(baseUrl: string): string {
  const trimmed = baseUrl.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(trimmed)) return trimmed;
  return `${trimmed}/chat/completions`;
}

const chatCompletionSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
        }),
      }),
    )
    .min(1),
});

const LLM_TIMEOUT_MS = 60_000;

async function callChatCompletion(
  config: LlmConfig,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  signal: AbortSignal,
): Promise<string> {
  let response: Response;
  try {
    response = await fetch(chatCompletionsUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        messages,
        temperature: 0.4,
        // Leaves room for reasoning models, whose thinking counts toward the limit.
        max_tokens: 4000,
        response_format: { type: 'json_object' },
      }),
      signal,
      cache: 'no-store',
    });
  } catch (error) {
    if (signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw new LlmError('timeout', 'The AI took too long to respond. Please try again.');
    }
    throw new LlmError('upstream', 'Could not reach the AI service. Please try again in a moment.');
  }

  if (!response.ok) {
    if (response.status === 402) {
      throw new LlmError(
        'no_credits',
        'The AI provider has no credits left. Please top up the account and try again.',
      );
    }
    if (response.status === 403) {
      throw new LlmError(
        'bad_key',
        'The AI provider rejected the API key. Please check the server configuration.',
      );
    }
    if (response.status === 429) {
      throw new LlmError(
        'rate_limited',
        'The AI service is busy right now. Please wait a moment and try again.',
      );
    }
    throw new LlmError(
      'upstream',
      'The AI service is temporarily unavailable. Please try again in a moment.',
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return '';
  }

  const parsed = chatCompletionSchema.safeParse(payload);
  if (!parsed.success) return '';
  return parsed.data.choices[0]?.message.content ?? '';
}

export type GenerateLessonResult =
  | { kind: 'lesson'; draft: ConceptDraft }
  | { kind: 'vague'; message: string };

/**
 * Calls the configured OpenAI-compatible chat completions API in JSON mode.
 * Retries once when the response is not valid lesson JSON. Throws LlmError for
 * configuration, network, upstream and repeated invalid-output failures.
 */
export async function generateLessonDraft(
  input: LessonPromptInput,
): Promise<GenerateLessonResult> {
  const config = readLlmConfig();
  if (!config) {
    throw new LlmError(
      'not_configured',
      'Lesson generation is not configured. Add LLM_API_KEY, LLM_BASE_URL and LLM_MODEL on the server.',
    );
  }

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [
    { role: 'system', content: LESSON_SYSTEM_PROMPT },
    { role: 'user', content: buildLessonUserMessage(input) },
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const content = await callChatCompletion(config, messages, controller.signal);
      const parsed = parseLessonContent(content);
      if (parsed.kind === 'lesson') return parsed;
      if (parsed.kind === 'vague') return parsed;
      // Invalid JSON or wrong shape: fall through and retry once.
    }
    throw new LlmError(
      'invalid_output',
      'The AI returned an unexpected answer. Please try again.',
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Generic JSON completion helper for non-lesson AI features. Validates the
 * parsed JSON against `schema` and retries once on invalid output. Lesson
 * generation continues to use generateLessonDraft() unchanged.
 */
export async function completeJson<T>(options: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
}): Promise<T> {
  const config = readLlmConfig();
  if (!config) {
    throw new LlmError(
      'not_configured',
      'AI features are not configured. Add LLM_API_KEY, LLM_BASE_URL and LLM_MODEL on the server.',
    );
  }

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [
    { role: 'system', content: options.system },
    { role: 'user', content: options.user },
  ];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      let response: Response;
      try {
        response = await fetch(chatCompletionsUrl(config.baseUrl), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          body: JSON.stringify({
            model: config.model,
            messages,
            temperature: 0.4,
            max_tokens: options.maxTokens ?? 3000,
            response_format: { type: 'json_object' },
          }),
          signal: controller.signal,
          cache: 'no-store',
        });
      } catch (error) {
        if (signalAborted(controller.signal, error)) {
          throw new LlmError('timeout', 'The AI took too long to respond. Please try again.');
        }
        throw new LlmError('upstream', 'Could not reach the AI service. Please try again in a moment.');
      }

      if (!response.ok) {
        throw llmStatusError(response.status);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        continue;
      }
      const parsedEnvelope = chatCompletionSchema.safeParse(payload);
      if (!parsedEnvelope.success) continue;
      const content = parsedEnvelope.data.choices[0]?.message.content ?? '';

      let json: unknown;
      try {
        json = JSON.parse(extractJsonObject(content));
      } catch {
        continue;
      }
      const validated = options.schema.safeParse(json);
      if (validated.success) return validated.data;
    }
    throw new LlmError(
      'invalid_output',
      'The AI returned an unexpected answer. Please try again.',
    );
  } finally {
    clearTimeout(timer);
  }
}

function signalAborted(signal: AbortSignal, error: unknown): boolean {
  return signal.aborted || (error instanceof DOMException && error.name === 'AbortError');
}

function llmStatusError(status: number): LlmError {
  if (status === 402) {
    return new LlmError(
      'no_credits',
      'The AI provider has no credits left. Please top up the account and try again.',
    );
  }
  if (status === 403) {
    return new LlmError(
      'bad_key',
      'The AI provider rejected the API key. Please check the server configuration.',
    );
  }
  if (status === 429) {
    return new LlmError(
      'rate_limited',
      'The AI service is busy right now. Please wait a moment and try again.',
    );
  }
  return new LlmError(
    'upstream',
    'The AI service is temporarily unavailable. Please try again in a moment.',
  );
}

import 'server-only';

import { NextResponse } from 'next/server';
import type { ZodError } from 'zod';
import { LlmError } from '@/lib/llm';
import {
  fieldErrorsFromZod,
  type ApiErrorCode,
  type ApiErrorInfo,
} from '@/lib/validation';

/** Typed JSON success response. Never cached (all data is per-user). */
export function jsonOk<T>(data: T, status = 200, headers?: HeadersInit): NextResponse {
  const response = NextResponse.json(data, { status, headers });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

/** Typed JSON error response: { error: { code, message, fieldErrors?, retryAfterSeconds? } } */
export function jsonError(
  status: number,
  code: ApiErrorCode,
  message: string,
  extra?: { fieldErrors?: Record<string, string[]>; retryAfterSeconds?: number },
  headers?: HeadersInit,
): NextResponse {
  const error: ApiErrorInfo = { code, message };
  if (extra?.fieldErrors) error.fieldErrors = extra.fieldErrors;
  if (extra?.retryAfterSeconds !== undefined) error.retryAfterSeconds = extra.retryAfterSeconds;
  const response = NextResponse.json({ error }, { status, headers });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

/** 400 response built from a ZodError. */
export function zodErrorResponse(
  error: ZodError,
  message = 'Please fix the highlighted fields and try again.',
): NextResponse {
  return jsonError(400, 'bad_request', message, { fieldErrors: fieldErrorsFromZod(error) });
}

/** Parses a JSON request body without ever throwing. */
export async function readJsonBody(
  request: Request,
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data: unknown = await request.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: jsonError(400, 'bad_request', 'Request body must be valid JSON.'),
    };
  }
}

export const UNAUTHORIZED_MESSAGE = 'You need to sign in to do that.';
export const SERVER_ERROR_MESSAGE = 'Something went wrong on our side. Please try again.';

/** Maps LlmError (402 / 403 / 429 / timeout / invalid output) to a friendly API response. */
export function llmErrorResponse(error: unknown): NextResponse {
  if (error instanceof LlmError) {
    switch (error.kind) {
      case 'not_configured':
        return jsonError(503, 'llm_not_configured', error.message);
      case 'no_credits':
        return jsonError(402, 'llm_failed', error.message);
      case 'bad_key':
        return jsonError(403, 'llm_failed', error.message);
      case 'rate_limited':
        return jsonError(429, 'rate_limited', error.message);
      case 'timeout':
        return jsonError(503, 'llm_failed', error.message);
      case 'invalid_output':
        return jsonError(502, 'llm_invalid_output', error.message);
      default:
        return jsonError(502, 'llm_failed', error.message);
    }
  }
  return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
}

import 'server-only';

import { NextResponse } from 'next/server';
import type { ZodError } from 'zod';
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

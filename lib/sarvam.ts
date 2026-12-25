import 'server-only';

import { NextResponse } from 'next/server';
import { jsonError } from '@/lib/http';

export const SARVAM_BASE_URL = 'https://api.sarvam.ai';
const SARVAM_TIMEOUT_MS = 30_000;

export type SarvamErrorKind = 'no_credits' | 'bad_key' | 'rate_limited' | 'bad_audio' | 'unavailable';

export class SarvamError extends Error {
  readonly kind: SarvamErrorKind;

  constructor(kind: SarvamErrorKind, message: string) {
    super(message);
    this.name = 'SarvamError';
    this.kind = kind;
  }
}

/** Server-only SARVAM_API_KEY. Never sent to the browser. */
export function getSarvamApiKey(): string | null {
  return process.env.SARVAM_API_KEY?.trim() || null;
}

/** Shared timeout + friendly 402 / 403 / 429 handling for Sarvam speech APIs. */
export async function callSarvam(
  endpoint: 'text-to-speech' | 'speech-to-text',
  init: { body: BodyInit; headers?: HeadersInit },
): Promise<Response> {
  const apiKey = getSarvamApiKey();
  if (!apiKey) {
    throw new SarvamError(
      'bad_key',
      'Speech features are not configured. Add SARVAM_API_KEY on the server.',
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SARVAM_TIMEOUT_MS);
  try {
    const response = await fetch(`${SARVAM_BASE_URL}/${endpoint}`, {
      method: 'POST',
      headers: { 'api-subscription-key': apiKey, ...init.headers },
      body: init.body,
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      if (response.status === 402) {
        throw new SarvamError(
          'no_credits',
          'Sarvam AI has no credits left. Please top up your account and try again.',
        );
      }
      if (response.status === 403) {
        throw new SarvamError(
          'bad_key',
          'Sarvam AI rejected the API key. Please check SARVAM_API_KEY on the server.',
        );
      }
      if (response.status === 429) {
        throw new SarvamError(
          'rate_limited',
          'Sarvam AI is busy right now. Please wait a moment and try again.',
        );
      }
      if (response.status === 400 || response.status === 422) {
        throw new SarvamError(
          'bad_audio',
          'Sarvam AI could not process that audio. Please try a shorter recording.',
        );
      }
      throw new SarvamError(
        'unavailable',
        'Sarvam AI is temporarily unavailable. Please try again in a moment.',
      );
    }
    return response;
  } catch (error) {
    if (error instanceof SarvamError) throw error;
    if (controller.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')) {
      throw new SarvamError('unavailable', 'Sarvam AI took too long to respond. Please try again.');
    }
    throw new SarvamError('unavailable', 'Could not reach Sarvam AI. Please try again in a moment.');
  } finally {
    clearTimeout(timer);
  }
}

export function sarvamErrorResponse(error: unknown): NextResponse {
  if (error instanceof SarvamError) {
    switch (error.kind) {
      case 'no_credits':
        return jsonError(402, 'llm_failed', error.message);
      case 'bad_key':
        return jsonError(403, 'llm_failed', error.message);
      case 'rate_limited':
        return jsonError(429, 'rate_limited', error.message);
      case 'bad_audio':
        return jsonError(400, 'bad_request', error.message);
      default:
        return jsonError(503, 'llm_failed', error.message);
    }
  }
  return jsonError(502, 'llm_failed', 'The speech service failed. Please try again.');
}

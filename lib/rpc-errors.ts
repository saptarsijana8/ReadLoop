import 'server-only';

import { jsonError, SERVER_ERROR_MESSAGE, UNAUTHORIZED_MESSAGE } from '@/lib/http';

interface DatabaseErrorLike {
  code?: string | null;
  message: string;
}

/**
 * Maps database / PostgREST errors from our RPCs (which raise SQLSTATE PT4xx)
 * to typed JSON responses. Unknown errors never leak raw database messages.
 */
export function databaseErrorResponse(error: DatabaseErrorLike) {
  const code = error.code ?? '';
  const custom = /^PT(\d{3})$/.exec(code);
  const status = custom
    ? Number(custom[1])
    : code === '23514' || code === '23502' || code === '22P02' || code === '23503'
      ? 400
      : 500;

  const messageIsSafe =
    Boolean(custom) || code === '23514' || code === '23502';

  switch (status) {
    case 400:
      return jsonError(
        400,
        'bad_request',
        messageIsSafe && error.message
          ? error.message
          : 'Some details are invalid. Please check the form and try again.',
      );
    case 401:
      return jsonError(401, 'unauthorized', UNAUTHORIZED_MESSAGE);
    case 403:
      return jsonError(403, 'forbidden', 'You do not have permission to do that.');
    case 404:
      return jsonError(404, 'not_found', error.message || 'We could not find that item.');
    case 409:
      return jsonError(
        409,
        'already_answered',
        error.message || 'This review has already been answered.',
      );
    default:
      return jsonError(500, 'server_error', SERVER_ERROR_MESSAGE);
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

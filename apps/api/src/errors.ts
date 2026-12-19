import { GraphError, type GraphErrorCode } from '@graphforge/algorithms';
import type { ApiFailure } from '@graphforge/shared';
import type { ZodError } from 'zod';

/** An error the API raises on purpose, with the HTTP status it should produce. */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static notFound(what: string): AppError {
    return new AppError(404, 'NOT_FOUND', `${what} not found`);
  }

  static validation(error: ZodError): AppError {
    return new AppError(
      400,
      'VALIDATION_ERROR',
      'Request validation failed',
      error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
    );
  }
}

/**
 * HTTP status for each error the algorithm engine can raise.
 *  - 404: the request names a node that is not in the graph
 *  - 409: the graph is well-formed but in a state the operation cannot work with
 *  - 422: the graph description itself is invalid
 */
const GRAPH_ERROR_STATUS: Record<GraphErrorCode, number> = {
  VERTEX_NOT_FOUND: 404,
  EDGE_NOT_FOUND: 404,
  CYCLE_DETECTED: 409,
  DUPLICATE_VERTEX: 422,
  DUPLICATE_EDGE: 422,
  INVALID_VERTEX_ID: 422,
  INVALID_DURATION: 422,
  INVALID_GRAPH: 422,
  INVALID_ARGUMENT: 422,
};

export interface ErrorResponse {
  statusCode: number;
  body: ApiFailure;
}

/** Converts any thrown value into the API's uniform error envelope. */
export function toErrorResponse(error: unknown): ErrorResponse {
  if (error instanceof AppError) {
    return envelope(error.statusCode, error.code, error.message, error.details);
  }
  if (error instanceof GraphError) {
    return envelope(GRAPH_ERROR_STATUS[error.code], error.code, error.message, error.details);
  }
  // Errors raised by Fastify itself (malformed JSON, payload too large, ...).
  const candidate = error as { statusCode?: unknown; code?: unknown; message?: unknown };
  if (
    typeof candidate?.statusCode === 'number' &&
    candidate.statusCode >= 400 &&
    candidate.statusCode < 500
  ) {
    return envelope(
      candidate.statusCode,
      typeof candidate.code === 'string' ? candidate.code : 'BAD_REQUEST',
      typeof candidate.message === 'string' ? candidate.message : 'Bad request',
    );
  }
  // Anything else is a bug or an infrastructure failure: never leak its details.
  return envelope(500, 'INTERNAL_ERROR', 'Internal server error');
}

function envelope(
  statusCode: number,
  code: string,
  message: string,
  details?: unknown,
): ErrorResponse {
  const body: ApiFailure = { success: false, error: { code, message } };
  if (details !== undefined) {
    body.error.details = details;
  }
  return { statusCode, body };
}

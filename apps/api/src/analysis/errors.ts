import { GraphError, type GraphErrorCode } from '@graphforge/algorithms';
import { AppError } from '../errors';

/**
 * An error crossing the worker boundary. Structured clone keeps only the
 * message of an Error, so the fields the API maps to HTTP statuses travel
 * explicitly and the original class is rebuilt on the main thread.
 */
export interface SerializedError {
  type: 'GraphError' | 'AppError' | 'Error';
  message: string;
  code?: string;
  statusCode?: number;
  details?: unknown;
}

export function serializeError(error: unknown): SerializedError {
  if (error instanceof GraphError) {
    return { type: 'GraphError', message: error.message, code: error.code, details: error.details };
  }
  if (error instanceof AppError) {
    return {
      type: 'AppError',
      message: error.message,
      code: error.code,
      statusCode: error.statusCode,
      details: error.details,
    };
  }
  return { type: 'Error', message: error instanceof Error ? error.message : String(error) };
}

export function deserializeError(error: SerializedError): Error {
  if (error.type === 'GraphError') {
    return new GraphError(error.code as GraphErrorCode, error.message, error.details);
  }
  if (error.type === 'AppError') {
    return new AppError(error.statusCode!, error.code!, error.message, error.details);
  }
  return new Error(error.message);
}

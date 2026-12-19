import type { ApiSuccess } from '@graphforge/shared';
import type { z } from 'zod';
import { AppError } from './errors';

/** Validates request input with a Zod schema; a failure becomes a 400 response. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw AppError.validation(result.error);
  }
  return result.data;
}

/** Wraps a result in the API's success envelope. */
export function ok<T>(data: T): ApiSuccess<T> {
  return { success: true, data };
}

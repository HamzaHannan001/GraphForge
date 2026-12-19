import { z } from 'zod';
import { isStorableJson, isStorableText, UNSTORABLE_TEXT_MESSAGE } from './text';

/**
 * Shape of the graph JSON that users import/export (see spec, Module 1).
 *
 * This schema checks the *shape* of the document only. Structural rules
 * (duplicate node ids, duplicate edges, edges that reference unknown nodes)
 * are enforced by graph validation, which is added with the graph engine.
 */
/**
 * Longest node id accepted. Ids are stored in a unique database index, which
 * cannot hold arbitrarily long values (PostgreSQL limits an index entry to
 * about 2,700 bytes); 200 characters is at most 800 bytes of UTF-8.
 */
export const MAX_NODE_ID_LENGTH = 200;

/**
 * Largest duration of one task. Keeps every sum of durations far inside the
 * range where numbers are exact: without a limit, two tasks of 1e308 add up
 * to Infinity, which JSON cannot represent.
 */
export const MAX_DURATION = 1_000_000_000;

export const graphNodeInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1, 'Node id must not be empty')
    .max(MAX_NODE_ID_LENGTH, `Node id must be at most ${MAX_NODE_ID_LENGTH} characters`)
    .refine(isStorableText, `Node id ${UNSTORABLE_TEXT_MESSAGE}`),
  duration: z
    .number()
    .finite()
    .nonnegative('Duration must be zero or greater')
    .max(MAX_DURATION, 'Duration must be at most 1,000,000,000'),
  metadata: z
    .record(z.string(), z.unknown())
    .refine(isStorableJson, `Metadata ${UNSTORABLE_TEXT_MESSAGE}`)
    .optional(),
});

/** Edge `from -> to`: `from` must finish before `to` can begin. */
export const graphEdgeInputSchema = z.object({
  from: z.string().trim().min(1, 'Edge source must not be empty'),
  to: z.string().trim().min(1, 'Edge target must not be empty'),
});

export const graphInputSchema = z.object({
  nodes: z.array(graphNodeInputSchema),
  edges: z.array(graphEdgeInputSchema),
});

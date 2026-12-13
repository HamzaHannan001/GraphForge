import { z } from 'zod';

/**
 * Shape of the graph JSON that users import/export (see spec, Module 1).
 *
 * This schema checks the *shape* of the document only. Structural rules
 * (duplicate node ids, duplicate edges, edges that reference unknown nodes)
 * are enforced by graph validation, which is added with the graph engine.
 */
export const graphNodeInputSchema = z.object({
  id: z.string().trim().min(1, 'Node id must not be empty'),
  duration: z.number().finite().nonnegative('Duration must be zero or greater'),
  metadata: z.record(z.string(), z.unknown()).optional(),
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

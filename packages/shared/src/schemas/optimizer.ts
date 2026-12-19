import { z } from 'zod';

/** Largest worker count the API will simulate. */
export const MAX_WORKERS = 64;

export const SCHEDULING_STRATEGY_IDS = [
  'sequential',
  'fifo',
  'critical-path-first',
  'longest-processing-time',
] as const;

export const schedulingStrategySchema = z.enum(SCHEDULING_STRATEGY_IDS);

const workerCountSchema = z
  .number()
  .int('Worker count must be a whole number')
  .min(1, 'At least 1 worker is required')
  .max(MAX_WORKERS, `At most ${MAX_WORKERS} workers are supported`);

/** Body of `POST /api/graphs/:id/simulate`. */
export const simulateRequestSchema = z.object({
  workers: workerCountSchema,
  /** Strategies to compare. Defaults to all of them. */
  strategies: z
    .array(schedulingStrategySchema)
    .min(1, 'Choose at least one strategy')
    .refine((list) => new Set(list).size === list.length, 'Strategies must not repeat')
    .default([...SCHEDULING_STRATEGY_IDS]),
  /**
   * When set, the response also reports the makespan of each strategy for
   * every worker count from 1 up to this number.
   */
  scalingUpTo: workerCountSchema.optional(),
});

export type SimulateRequest = z.infer<typeof simulateRequestSchema>;

/** Body of `POST /api/graphs/:id/incremental`. */
export const incrementalRequestSchema = z.object({
  /** Ids of the nodes that changed. */
  changed: z
    .array(z.string().trim().min(1, 'Node id must not be empty'))
    .min(1, 'Name at least one changed node')
    .max(10_000, 'Too many changed nodes'),
  /** Workers available for the rebuild. */
  workers: workerCountSchema.default(1),
  strategy: schedulingStrategySchema.default('critical-path-first'),
});

export type IncrementalRequest = z.infer<typeof incrementalRequestSchema>;

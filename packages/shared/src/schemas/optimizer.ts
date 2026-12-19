import { z } from 'zod';
import { MAX_DURATION } from './graph';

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

const scenarioSettingsSchema = z.object({
  workers: workerCountSchema,
  strategy: schedulingStrategySchema,
});

/** Body of `POST /api/graphs/:id/what-if`. */
export const whatIfRequestSchema = z.object({
  /** The configuration to compare against. */
  baseline: scenarioSettingsSchema,
  /** The configuration to try. */
  scenario: scenarioSettingsSchema.extend({
    /** New durations for some tasks; the stored graph is not changed. */
    durations: z
      .array(
        z.object({
          id: z.string().trim().min(1, 'Node id must not be empty'),
          duration: z
            .number()
            .min(0, 'Duration must not be negative')
            .max(MAX_DURATION, 'Duration must be at most 1,000,000,000'),
        }),
      )
      .max(10_000, 'Too many duration changes')
      .refine(
        (list) => new Set(list.map((entry) => entry.id)).size === list.length,
        'A node may be given only one new duration',
      )
      .default([]),
  }),
});

export type WhatIfRequest = z.infer<typeof whatIfRequestSchema>;

/** Body of `POST /api/graphs/:id/scaling`. */
export const scalingRequestSchema = z
  .object({
    /** Report the makespan for every worker count from 1 up to this number. */
    upTo: workerCountSchema.default(16),
    /**
     * Strategies to report. Defaults to the parallel ones: `sequential` always
     * uses one worker, so its makespan does not change with the worker count.
     */
    strategies: z
      .array(schedulingStrategySchema)
      .min(1, 'Choose at least one strategy')
      .refine((list) => new Set(list).size === list.length, 'Strategies must not repeat')
      .default(['fifo', 'critical-path-first', 'longest-processing-time']),
  })
  // A POST without a body means "use the defaults".
  .default({ upTo: 16, strategies: ['fifo', 'critical-path-first', 'longest-processing-time'] });

export type ScalingRequest = z.infer<typeof scalingRequestSchema>;

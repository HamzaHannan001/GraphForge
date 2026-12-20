import { z } from 'zod';
import { simulateRequestSchema, whatIfRequestSchema } from './optimizer';
import { isStorableText, UNSTORABLE_TEXT_MESSAGE } from './text';

/** Body of `POST /api/graphs/:id/compare`: compare this version with another one. */
export const compareVersionsRequestSchema = z.object({
  /** Id of the graph version to compare with (the "after" side). */
  other: z.uuid('other must be a graph version id'),
  /** Workers for the makespan comparison. */
  workers: simulateRequestSchema.shape.workers.default(4),
});

export type CompareVersionsRequest = z.input<typeof compareVersionsRequestSchema>;

/** Body of `POST /api/graphs/:id/scenarios`: keep a what-if configuration. */
export const saveScenarioSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Scenario name must not be empty')
    .max(120, 'Scenario name must be at most 120 characters')
    .refine(isStorableText, `Scenario name ${UNSTORABLE_TEXT_MESSAGE}`),
  request: whatIfRequestSchema,
});

export type SaveScenarioRequest = z.input<typeof saveScenarioSchema>;

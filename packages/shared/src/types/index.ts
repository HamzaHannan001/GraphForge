import type { z } from 'zod';
import type {
  graphEdgeInputSchema,
  graphInputSchema,
  graphNodeInputSchema,
} from '../schemas/graph';

export type * from './api';
export type * from './analysis';
export type * from './project';
export type * from './dashboard';
export type * from './optimizer';
export type * from './benchmark';
export type * from './versions';

// Types are inferred from the Zod schemas so that validation and typing can never drift apart.
export type GraphNodeInput = z.infer<typeof graphNodeInputSchema>;
export type GraphEdgeInput = z.infer<typeof graphEdgeInputSchema>;
export type GraphInput = z.infer<typeof graphInputSchema>;

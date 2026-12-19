import { z } from 'zod';

/** Body of `POST /api/graphs/:id/traverse`. */
export const traverseRequestSchema = z.object({
  algorithm: z.enum(['bfs', 'dfs']),
  /** Id of the node to start from. */
  start: z.string().trim().min(1, 'Start node id must not be empty'),
});

export type TraverseRequest = z.infer<typeof traverseRequestSchema>;

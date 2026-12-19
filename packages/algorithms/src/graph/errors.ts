export type GraphErrorCode =
  | 'INVALID_VERTEX_ID'
  | 'INVALID_DURATION'
  | 'DUPLICATE_VERTEX'
  | 'VERTEX_NOT_FOUND'
  | 'DUPLICATE_EDGE'
  | 'EDGE_NOT_FOUND'
  | 'INVALID_GRAPH'
  | 'INVALID_ARGUMENT'
  | 'CYCLE_DETECTED';

/**
 * Error thrown by the graph engine. `code` is stable and machine-readable so
 * callers (for example the API) can map it to a response without parsing messages.
 */
export class GraphError extends Error {
  readonly code: GraphErrorCode;
  /** Optional structured detail, e.g. the list of validation issues. */
  readonly details?: unknown;

  constructor(code: GraphErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'GraphError';
    this.code = code;
    this.details = details;
  }
}

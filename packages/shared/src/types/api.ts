/**
 * Response envelope used by every API endpoint, so the frontend can handle
 * success and failure uniformly.
 */
export interface ApiSuccess<T> {
  success: true;
  data: T;
}

export interface ApiFailure {
  success: false;
  error: {
    /** Stable machine-readable code, e.g. `NOT_FOUND`, `VALIDATION_ERROR`. */
    code: string;
    /** Human-readable explanation. */
    message: string;
    /** Optional structured detail, e.g. per-field validation issues. */
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

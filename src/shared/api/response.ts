import type { ErrorCode } from './error-codes';

/** Field-level problem, used for validation (422) and conflicts (409). */
export interface ErrorDetail {
  /** Dot path of the offending field, e.g. "address.city". Omitted for non-field errors. */
  field?: string;
  /** Which part of the request: body | query | params. */
  location?: 'body' | 'query' | 'params';
  /** Human-readable, safe to show next to the field. */
  message: string;
  /** Machine code from Zod or the domain, e.g. "too_small", "taken". */
  code?: string;
}

/** Every successful response. `data` is optional (e.g. DELETE and logout return only a message). */
export interface ApiSuccessResponse<TData = undefined, TMeta = undefined> {
  success: true;
  statusCode: number;
  message: string;
  data?: TData;
  meta?: TMeta;
}

/** Every failed response. Generic over the details payload. */
export interface ApiErrorResponse<TDetails = ErrorDetail[]> {
  success: false;
  statusCode: number;
  /** Human-readable, safe to surface in the UI. */
  message: string;
  error: {
    code: ErrorCode;
    details?: TDetails;
  };
  /** Same value as the X-Request-ID response header. */
  requestId: string;
  /** ONLY when NODE_ENV === 'development'. */
  stack?: string;
}

export interface PaginationMeta {
  page: number;
  perPage: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

export interface CursorMeta {
  limit: number;
  nextCursor: string | null;
  hasNextPage: boolean;
}

export type ApiResponse<TData = undefined, TMeta = undefined> =
  ApiSuccessResponse<TData, TMeta> | ApiErrorResponse;

export type PaginatedResponse<TItem> = ApiSuccessResponse<TItem[], { pagination: PaginationMeta }>;
export type CursorResponse<TItem> = ApiSuccessResponse<TItem[], { cursor: CursorMeta }>;

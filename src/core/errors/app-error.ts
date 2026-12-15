import { ERROR_CODES, type ErrorCode, type ErrorDetail } from '@/shared';

export interface AppErrorOptions {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: ErrorDetail[];
  /** Extra response headers, e.g. Retry-After. */
  headers?: Record<string, string>;
  /** false = programmer/unknown error: logged at error level with stack, message hidden from the client. */
  isOperational?: boolean;
  /** true = the error handler also clears the auth cookies (invalid/reused refresh token). */
  clearAuthCookies?: boolean;
  cause?: unknown;
}

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly details: ErrorDetail[] | undefined;
  public readonly headers: Record<string, string> | undefined;
  public readonly isOperational: boolean;
  public readonly clearAuthCookies: boolean;

  constructor(options: AppErrorOptions) {
    super(options.message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AppError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.details = options.details;
    this.headers = options.headers;
    this.isOperational = options.isOperational ?? true;
    this.clearAuthCookies = options.clearAuthCookies ?? false;
    Error.captureStackTrace?.(this, new.target);
  }

  static badRequest(message: string, code: ErrorCode = ERROR_CODES.MALFORMED_JSON, details?: ErrorDetail[]) {
    return new AppError({ statusCode: 400, code, message, ...(details && { details }) });
  }

  static unauthorized(
    message = 'Sign in to continue.',
    code: ErrorCode = ERROR_CODES.AUTH_REQUIRED,
    extra: { clearAuthCookies?: boolean } = {},
  ) {
    return new AppError({ statusCode: 401, code, message, ...extra });
  }

  static forbidden(
    message = "You don't have permission to do this.",
    code: ErrorCode = ERROR_CODES.FORBIDDEN,
  ) {
    return new AppError({ statusCode: 403, code, message });
  }

  static notFound(message: string, code: ErrorCode) {
    return new AppError({ statusCode: 404, code, message });
  }

  static conflict(message: string, code: ErrorCode, details?: ErrorDetail[]) {
    return new AppError({ statusCode: 409, code, message, ...(details && { details }) });
  }

  static unprocessable(
    message: string,
    code: ErrorCode = ERROR_CODES.VALIDATION_FAILED,
    details?: ErrorDetail[],
  ) {
    return new AppError({ statusCode: 422, code, message, ...(details && { details }) });
  }

  static tooManyRequests(
    message: string,
    retryAfterSeconds: number,
    code: ErrorCode = ERROR_CODES.RATE_LIMITED,
  ) {
    return new AppError({
      statusCode: 429,
      code,
      message,
      headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSeconds))) },
    });
  }

  static internal(cause?: unknown) {
    return new AppError({
      statusCode: 500,
      code: ERROR_CODES.INTERNAL_ERROR,
      message: 'Something went wrong on our side. Try again in a moment.',
      isOperational: false,
      cause,
    });
  }

  static unavailable(message = 'The service is temporarily unavailable.') {
    return new AppError({ statusCode: 503, code: ERROR_CODES.SERVICE_UNAVAILABLE, message });
  }
}

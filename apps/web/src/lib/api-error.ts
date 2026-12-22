import type { ErrorBody, ErrorCode } from '@app/shared';

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly candidates: { id: string; name: string }[] = [],
  ) {
    super(message);
  }

  static from(status: number, body: unknown): ApiError {
    const error = (body as Partial<ErrorBody> | null | undefined)?.error;
    if (error && typeof error.message === 'string') {
      return new ApiError(status, error.code, error.message, error.candidates);
    }
    return new ApiError(status, 'internal', 'Something went wrong on our side. Try again.');
  }
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Couldn't reach the server. Check your connection and try again.";

import type { ErrorBody, ErrorCode } from '@app/shared';
import type { ErrorRequestHandler } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { UnreadableFile } from '../ingest/types.js';

const STATUS: Record<ErrorCode, number> = {
  invalid_request: 400,
  unauthenticated: 401,
  invalid_credentials: 401,
  email_taken: 409,
  not_found: 404,
  possible_new_version: 409,
  duplicate: 409,
  unsupported_file: 415,
  file_too_large: 413,
  rate_limited: 429,
  answer_unavailable: 503,
  internal: 500,
};

/** An error whose message is written for the person using the app. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly candidates?: { id: string; name: string }[],
  ) {
    super(message);
  }
}

/** Used for missing rows and for other people's rows alike, so ids cannot be probed. */
export const notFound = () => new AppError('not_found', 'We could not find that.');

export const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (res.headersSent) return next(error);
  const known = toAppError(error);
  if (known.code === 'internal') {
    // Database errors can carry row values in `detail`, so log only the safe parts.
    const e = error instanceof Error ? error : new Error('non-error thrown');
    console.error('unexpected error:', e.name, 'code' in e ? e.code : '', e.stack?.split('\n').slice(1, 4).join('\n'));
  }
  const body: ErrorBody = {
    error: { code: known.code, message: known.message, ...(known.candidates && { candidates: known.candidates }) },
  };
  res.status(STATUS[known.code]).json(body);
};

function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof UnreadableFile) return new AppError('unsupported_file', error.message);
  if (error instanceof ZodError) return new AppError('invalid_request', error.issues[0]?.message ?? 'Invalid request.');
  if (error instanceof multer.MulterError) {
    return error.code === 'LIMIT_FILE_SIZE'
      ? new AppError('file_too_large', 'Files can be up to 50 MB.')
      : new AppError('invalid_request', 'Send one file at a time.');
  }
  // Malformed JSON and oversized bodies from express.json().
  if (error instanceof Error && 'type' in error && String(error.type).startsWith('entity.')) {
    return new AppError('invalid_request', 'The request could not be read.');
  }
  return new AppError('internal', 'Something went wrong on our side. Please try again.');
}

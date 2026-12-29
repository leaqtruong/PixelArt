export class AppError extends Error {
  constructor(status, message, code = 'app_error', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function assert(condition, status, message, code) {
  if (!condition) throw new AppError(status, message, code);
}

export function toPublicError(error) {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: { error: { code: error.code, message: error.message, details: error.details } },
    };
  }
  return {
    status: 500,
    body: { error: { code: 'internal_error', message: 'Unexpected server error.' } },
  };
}

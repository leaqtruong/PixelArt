import { toPublicError } from '../utils/errors.js';
import { createLogger } from '../logger.js';

const log = createLogger('http');

export function notFoundHandler(req, res) {
  res.status(404).json({ error: { code: 'not_found', message: `No route for ${req.method} ${req.path}` } });
}

export function errorHandler(error, req, res, _next) {
  const { status, body } = toPublicError(error);
  if (status >= 500) log.error(`${req.method} ${req.path} failed`, error);
  else log.warn(`${req.method} ${req.path} -> ${status}: ${body.error.message}`);
  res.status(status).json(body);
}

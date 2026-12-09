import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ success: false, message: 'Endpoint not found.', code: 'NOT_FOUND' });
};

/** One error shape for the whole API. Internal details are logged, never returned. */
export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  const send = (status: number, message: string, code: string, extra: object = {}) =>
    res.status(status).json({ success: false, message, code, ...extra });

  if (err instanceof ZodError) {
    const errors = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    return send(400, errors[0]?.message ?? 'Invalid input.', 'VALIDATION_ERROR', { errors });
  }
  if (err instanceof AppError) return send(err.status, err.message, err.code, err.data ? { data: err.data } : {});
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') return send(409, 'A record with that value already exists.', 'DUPLICATE');
    if (err.code === 'P2003') return send(409, 'This record is referenced by other data.', 'IN_USE');
    if (err.code === 'P2025') return send(404, 'Record not found.', 'NOT_FOUND');
  }
  if (err?.type === 'entity.too.large') return send(413, 'Request is too large.', 'TOO_LARGE');
  if (err?.type === 'entity.parse.failed') return send(400, 'Malformed JSON.', 'BAD_REQUEST');
  logger.error({ err, path: req.path }, 'Unhandled error');
  return send(500, 'Something went wrong. Please try again.', 'SERVER_ERROR');
};

import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../utils/env.js';
import { prisma } from '../utils/prisma.js';
import { AppError, forbidden } from '../utils/errors.js';
import { can, type AuthUser, type Permission } from '../utils/permissions.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const expired = () => new AppError(401, 'Your session has expired. Please sign in again.', 'UNAUTHENTICATED');

/** Verifies the access token and re-reads the user, so role/status changes apply immediately. */
export const authenticate: RequestHandler = async (req, _res, next) => {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw expired();
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(header.slice(7), env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    throw expired();
  }
  const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
  if (!user || user.status !== 'ACTIVE' || user.tokenVersion !== payload.v) throw expired();
  const { id, name, email, role, departmentId, mustChangePassword } = user;
  req.user = { id, name, email, role, departmentId, mustChangePassword };
  next();
};

export const requirePasswordChanged: RequestHandler = (req, _res, next) => {
  if (req.user!.mustChangePassword) {
    throw new AppError(403, 'Change your temporary password to continue.', 'PASSWORD_CHANGE_REQUIRED');
  }
  next();
};

export const requirePermission =
  (...permissions: Permission[]): RequestHandler =>
  (req, _res, next) => {
    if (!permissions.some((p) => can(req.user!.role, p))) throw forbidden();
    next();
  };

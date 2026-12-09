import type { Request } from 'express';
import jwt from 'jsonwebtoken';
import type { User } from '@prisma/client';
import { prisma } from '../utils/prisma.js';
import { env, allowedOrigins } from '../utils/env.js';
import { hashPassword, randomToken, sha256, verifyPassword } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { permissionsFor } from '../utils/permissions.js';
import { sendPasswordReset } from '../utils/mailer.js';

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const ROTATION_GRACE_MS = 20_000;
const dummyHash = hashPassword(randomToken());

export const publicUser = (u: Pick<User, 'id' | 'name' | 'email' | 'role' | 'departmentId' | 'mustChangePassword'>) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  departmentId: u.departmentId,
  mustChangePassword: u.mustChangePassword,
  permissions: permissionsFor(u.role),
});

async function issueSession(user: User) {
  const accessToken = jwt.sign({ v: user.tokenVersion }, env.JWT_SECRET, {
    subject: String(user.id),
    expiresIn: Math.round(env.ACCESS_TOKEN_MINUTES * 60),
    algorithm: 'HS256',
  });
  const refreshToken = randomToken(48);
  await prisma.refreshToken.create({
    data: { userId: user.id, tokenHash: sha256(refreshToken), expiresAt: new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 864e5) },
  });
  return { accessToken, refreshToken, user: publicUser(user) };
}

export async function login(req: Request, email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  const valid = await verifyPassword(user?.passwordHash ?? (await dummyHash), password);
  const locked = !!user?.lockedUntil && user.lockedUntil > new Date();

  if (!user || !valid || user.status !== 'ACTIVE' || locked) {
    if (user && !valid && !locked) {
      const failures = user.failedLogins + 1;
      await prisma.user.update({
        where: { id: user.id },
        data:
          failures >= MAX_FAILURES
            ? { failedLogins: 0, lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) }
            : { failedLogins: failures },
      });
    }
    await audit(req, 'LOGIN_FAILED', 'user', user?.id ?? null, `Failed sign-in for ${email}`, { userId: user?.id ?? null });
    // Same message for every cause, so accounts cannot be enumerated.
    throw new AppError(401, 'Invalid email or password, or the account is unavailable.', 'INVALID_CREDENTIALS');
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await audit(req, 'LOGIN', 'user', user.id, `${user.email} signed in`, { userId: user.id });
  return issueSession(updated);
}

/** Rotates the refresh token. Replaying an old one revokes every session for that user. */
export async function refresh(token: string | undefined) {
  const fail = new AppError(401, 'Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
  if (!token) throw fail;
  const record = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!record || record.expiresAt < new Date() || record.user.status !== 'ACTIVE') throw fail;

  if (record.revokedAt) {
    const recentRotation = record.rotated && Date.now() - record.revokedAt.getTime() < ROTATION_GRACE_MS;
    if (!recentRotation) {
      if (record.rotated) await revokeAllSessions(record.userId);
      throw fail;
    }
  } else {
    await prisma.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date(), rotated: true } });
  }
  return issueSession(record.user);
}

export async function logout(token: string | undefined) {
  if (!token) return;
  await prisma.refreshToken.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

/** Ends refresh sessions and invalidates outstanding access tokens. */
export async function revokeAllSessions(userId: number) {
  await prisma.$transaction([
    prisma.refreshToken.updateMany({ where: { userId }, data: { revokedAt: new Date(), rotated: false } }),
    prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } }),
  ]);
}

export async function changePassword(req: Request, currentPassword: string, newPassword: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await verifyPassword(user.passwordHash, currentPassword))) {
    throw new AppError(400, 'Current password is incorrect.', 'INVALID_PASSWORD');
  }
  if (currentPassword === newPassword) throw new AppError(400, 'Choose a different password.', 'SAME_PASSWORD');
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false },
  });
  await revokeAllSessions(user.id);
  await audit(req, 'PASSWORD_CHANGED', 'user', user.id, 'Password changed');
  return issueSession(await prisma.user.findUniqueOrThrow({ where: { id: user.id } }));
}

export async function forgotPassword(req: Request, email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.status !== 'ACTIVE') return;
  const token = randomToken();
  await prisma.passwordReset.create({
    data: { userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
  });
  await audit(req, 'PASSWORD_RESET_REQUESTED', 'user', user.id, `Reset requested for ${email}`, { userId: user.id });
  // Not awaited: response time must not reveal whether the account exists.
  void sendPasswordReset(email, `${allowedOrigins[0]}/reset-password#token=${token}`).catch(() => {});
}

export async function resetPassword(req: Request, token: string, newPassword: string) {
  const invalid = new AppError(400, 'This reset link is invalid or has expired.', 'INVALID_RESET_TOKEN');
  const record = await prisma.passwordReset.findUnique({ where: { tokenHash: sha256(token) }, include: { user: true } });
  if (!record || record.user.status !== 'ACTIVE') throw invalid;
  const claimed = await prisma.passwordReset.updateMany({
    where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (claimed.count !== 1) throw invalid;
  await prisma.user.update({
    where: { id: record.userId },
    data: { passwordHash: await hashPassword(newPassword), mustChangePassword: false, failedLogins: 0, lockedUntil: null },
  });
  await revokeAllSessions(record.userId);
  await audit(req, 'PASSWORD_RESET', 'user', record.userId, 'Password reset by email link', { userId: record.userId });
}

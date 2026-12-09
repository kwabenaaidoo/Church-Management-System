import type { Request } from 'express';
import type { z } from 'zod';
import { prisma } from '../utils/prisma.js';
import { hashPassword, temporaryPassword } from '../utils/crypto.js';
import { AppError, notFound } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { revokeAllSessions } from './auth.service.js';
import type { userSchema } from '../validators/index.js';

const select = {
  id: true, name: true, email: true, role: true, status: true, departmentId: true,
  mustChangePassword: true, lastLoginAt: true, createdAt: true, department: { select: { name: true } },
} as const;

export const listUsers = () => prisma.user.findMany({ select, orderBy: { name: 'asc' } });

export async function createUser(req: Request, input: z.infer<typeof userSchema>) {
  const password = temporaryPassword();
  const user = await prisma.user.create({
    data: {
      ...input,
      departmentId: input.role === 'DEPARTMENT_LEADER' ? input.departmentId : null,
      passwordHash: await hashPassword(password),
      mustChangePassword: true,
    },
    select,
  });
  await audit(req, 'USER_CREATED', 'user', user.id, `Created ${user.email} as ${user.role}`);
  return { user, temporaryPassword: password };
}

export async function updateUser(req: Request, id: number, input: z.infer<typeof userSchema>) {
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) throw notFound('User');
  const losingAccess = existing.role === 'SUPER_ADMIN' && (input.role !== 'SUPER_ADMIN' || input.status !== 'ACTIVE');
  if (id === req.user!.id && (input.role !== existing.role || input.status !== 'ACTIVE')) {
    throw new AppError(409, 'You cannot change your own role or disable yourself.', 'SELF_CHANGE');
  }
  if (losingAccess) {
    const others = await prisma.user.count({ where: { role: 'SUPER_ADMIN', status: 'ACTIVE', id: { not: id } } });
    if (!others) throw new AppError(409, 'At least one active Super Admin is required.', 'LAST_SUPER_ADMIN');
  }
  const user = await prisma.user.update({
    where: { id },
    data: { ...input, departmentId: input.role === 'DEPARTMENT_LEADER' ? input.departmentId : null },
    select,
  });
  if (input.status !== 'ACTIVE' || input.email !== existing.email) await revokeAllSessions(id);
  const roleChanged = existing.role !== user.role;
  await audit(
    req,
    roleChanged ? 'USER_ROLE_CHANGED' : 'USER_UPDATED',
    'user',
    id,
    roleChanged ? `${user.email}: ${existing.role} -> ${user.role}` : `Updated ${user.email} (${user.status})`,
  );
  return user;
}

export async function resetUserPassword(req: Request, id: number) {
  const password = temporaryPassword();
  await prisma.user.update({
    where: { id },
    data: { passwordHash: await hashPassword(password), mustChangePassword: true, failedLogins: 0, lockedUntil: null },
  });
  await revokeAllSessions(id);
  await audit(req, 'USER_PASSWORD_RESET', 'user', id, 'Temporary password issued');
  return { temporaryPassword: password };
}

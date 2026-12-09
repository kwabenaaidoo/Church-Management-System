import type { Request } from 'express';
import { prisma, type Tx } from './prisma.js';

export async function audit(
  req: Request,
  action: string,
  entity: string,
  entityId: number | string | null,
  description: string,
  options: { tx?: Tx; userId?: number | null } = {},
) {
  await (options.tx ?? prisma).auditLog.create({
    data: {
      userId: options.userId !== undefined ? options.userId : (req.user?.id ?? null),
      action,
      entity,
      entityId: entityId === null ? null : String(entityId),
      description: description.slice(0, 1000),
      ipAddress: req.ip?.slice(0, 45) ?? null,
    },
  });
}

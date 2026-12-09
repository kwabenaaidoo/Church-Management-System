// Church events and departments.
import type { Request } from 'express';
import type { ServiceStatus, Service, Prisma } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../utils/prisma.js';
import { AppError, notFound } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { toDate, ymd } from '../utils/dates.js';
import { scopeDepartment, type AuthUser } from '../utils/permissions.js';
import type { departmentSchema, serviceQuery, serviceSchema } from '../validators/index.js';

const serializeService = (s: Service & { _count?: { attendance: number } }) => {
  const { _count, ...rest } = s;
  return { ...rest, serviceDate: ymd(s.serviceDate), attendanceCount: _count?.attendance ?? 0 };
};

export async function listServices(user: AuthUser, q: z.infer<typeof serviceQuery>) {
  const where: Prisma.ServiceWhereInput = {
    status: q.status,
    serviceDate: q.from || q.to ? { gte: q.from ? toDate(q.from) : undefined, lte: q.to ? toDate(q.to) : undefined } : undefined,
  };
  const departmentId = scopeDepartment(user);
  const [total, rows] = await Promise.all([
    prisma.service.count({ where }),
    prisma.service.findMany({
      where,
      include: { _count: { select: { attendance: departmentId === undefined ? true : { where: { departmentId } } } } },
      orderBy: [{ serviceDate: 'desc' }, { startTime: 'desc' }, { id: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
  ]);
  return { items: rows.map(serializeService), total, page: q.page, pageSize: q.pageSize };
}

const TRANSITIONS: Record<ServiceStatus, ServiceStatus[]> = {
  SCHEDULED: ['ACTIVE', 'CANCELLED'],
  ACTIVE: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['ACTIVE'],
  CANCELLED: ['SCHEDULED'],
};

export async function createService(req: Request, input: z.infer<typeof serviceSchema>) {
  if (!['SCHEDULED', 'ACTIVE'].includes(input.status)) {
    throw new AppError(400, 'New services must be Scheduled or Active.', 'INVALID_STATUS');
  }
  const service = await prisma.service.create({
    data: { ...input, serviceDate: toDate(input.serviceDate), activatedAt: input.status === 'ACTIVE' ? new Date() : null },
  });
  await audit(req, 'SERVICE_CREATED', 'service', service.id, `Created "${service.name}" on ${input.serviceDate}`);
  return serializeService(service);
}

export async function updateService(req: Request, id: number, input: z.infer<typeof serviceSchema>) {
  const existing = await prisma.service.findUnique({ where: { id }, include: { _count: { select: { attendance: true } } } });
  if (!existing) throw notFound('Service');
  if (input.status !== existing.status && !TRANSITIONS[existing.status].includes(input.status)) {
    throw new AppError(409, `A ${existing.status.toLowerCase()} service cannot become ${input.status.toLowerCase()}.`, 'INVALID_STATUS');
  }
  const dateChanged = ymd(existing.serviceDate) !== input.serviceDate;
  if (dateChanged && existing._count.attendance > 0) {
    throw new AppError(409, 'The date cannot change after attendance has been recorded.', 'HAS_ATTENDANCE');
  }
  const stamps: Prisma.ServiceUpdateInput = {};
  if (input.status !== existing.status) {
    if (input.status === 'ACTIVE') Object.assign(stamps, { activatedAt: existing.activatedAt ?? new Date(), completedAt: null });
    if (input.status === 'COMPLETED' || input.status === 'CANCELLED') stamps.completedAt = new Date();
  }
  const service = await prisma.service.update({ where: { id }, data: { ...input, serviceDate: toDate(input.serviceDate), ...stamps } });
  await audit(
    req, 'SERVICE_UPDATED', 'service', id,
    existing.status === service.status ? `Updated "${service.name}"` : `"${service.name}": ${existing.status} -> ${service.status}`,
  );
  return serializeService(service);
}

export async function deleteService(req: Request, id: number) {
  const service = await prisma.service.findUnique({ where: { id }, include: { _count: { select: { attendance: true } } } });
  if (!service) throw notFound('Service');
  if (service._count.attendance > 0) {
    throw new AppError(409, 'This service has attendance records. Cancel it instead of deleting.', 'HAS_ATTENDANCE');
  }
  await prisma.service.delete({ where: { id } });
  await audit(req, 'SERVICE_DELETED', 'service', id, `Deleted "${service.name}"`);
}

export async function listDepartments(user: AuthUser) {
  const departmentId = scopeDepartment(user);
  const rows = await prisma.department.findMany({
    where: departmentId === undefined ? {} : { id: departmentId },
    include: { _count: { select: { members: { where: { deletedAt: null } } } } },
    orderBy: { name: 'asc' },
  });
  return rows.map(({ _count, ...d }) => ({ ...d, memberCount: _count.members }));
}

export async function createDepartment(req: Request, input: z.infer<typeof departmentSchema>) {
  const department = await prisma.department.create({ data: input });
  await audit(req, 'DEPARTMENT_CREATED', 'department', department.id, `Created ${department.name}`);
  return department;
}

export async function updateDepartment(req: Request, id: number, input: z.infer<typeof departmentSchema>) {
  const department = await prisma.department.update({ where: { id }, data: input });
  await audit(req, 'DEPARTMENT_UPDATED', 'department', id, `Updated ${department.name} (${department.status})`);
  return department;
}

export async function deleteDepartment(req: Request, id: number) {
  const department = await prisma.department.findUnique({
    where: { id },
    include: { _count: { select: { members: true, attendance: true, leaders: true } } },
  });
  if (!department) throw notFound('Department');
  const { members, attendance, leaders } = department._count;
  if (members || attendance || leaders) {
    throw new AppError(409, 'This department has members, leaders or history. Disable it instead.', 'IN_USE');
  }
  await prisma.department.delete({ where: { id } });
  await audit(req, 'DEPARTMENT_DELETED', 'department', id, `Deleted ${department.name}`);
}

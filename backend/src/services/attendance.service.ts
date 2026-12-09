import type { Request } from 'express';
import type { AttendanceMethod, Member, Prisma, Service } from '@prisma/client';
import type { z } from 'zod';
import { prisma, isUniqueViolation } from '../utils/prisma.js';
import { env } from '../utils/env.js';
import { QR_PREFIX, sha256 } from '../utils/crypto.js';
import { AppError, notFound } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { localTime, toDate, ymd } from '../utils/dates.js';
import { can, scopeDepartment, type AuthUser } from '../utils/permissions.js';
import { fullName, memberSearch } from './member.service.js';
import type { attendanceQuery, scanSchema, syncSchema, manualSchema, correctionSchema } from '../validators/index.js';

type ScanMember = Member & { department: { name: string } | null; photo: { updatedAt: Date } | null };
const memberInclude = { department: { select: { name: true } }, photo: { select: { updatedAt: true } } } as const;

const card = (m: ScanMember, checkInTime: Date) => ({
  member: {
    id: m.id,
    memberId: m.memberId,
    name: fullName(m),
    department: m.department?.name ?? null,
    photoVersion: m.photo?.updatedAt.getTime() ?? null,
  },
  checkInTime,
});

/** The QR content is untrusted input: only the hash lookup decides who it is. */
async function resolveToken(payload: string): Promise<ScanMember> {
  const invalid = new AppError(400, 'Invalid QR code.', 'INVALID_QR');
  if (!payload.startsWith(QR_PREFIX)) throw invalid;
  const token = payload.slice(QR_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalid;
  const qr = await prisma.memberQrCode.findUnique({
    where: { tokenHash: sha256(token) },
    include: { member: { include: memberInclude } },
  });
  if (!qr) throw invalid;
  if (qr.status !== 'ACTIVE') throw new AppError(410, 'This QR code has been disabled.', 'QR_REVOKED');
  assertCanAttend(qr.member);
  return qr.member;
}

function assertCanAttend(member: Member) {
  if (member.deletedAt) throw new AppError(404, 'Member not found.', 'MEMBER_NOT_FOUND');
  if (member.membershipStatus !== 'ACTIVE') {
    throw new AppError(403, `${fullName(member)} is not an active member.`, 'MEMBER_INACTIVE');
  }
}

/** Single write path for every method; the unique index is the final duplicate guard. */
async function createRecord(
  member: ScanMember,
  service: Service,
  method: AttendanceMethod,
  userId: number,
  checkInTime = new Date(),
  syncedOffline = false,
) {
  try {
    return await prisma.attendance.create({
      data: {
        memberId: member.id,
        serviceId: service.id,
        departmentId: member.departmentId,
        attendanceDate: service.serviceDate,
        checkInTime,
        method,
        scannerUserId: userId,
        syncedOffline,
      },
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const existing = await prisma.attendance.findUniqueOrThrow({
      where: { memberId_serviceId: { memberId: member.id, serviceId: service.id } },
    });
    throw new AppError(
      409,
      `${fullName(member)} was already marked present at ${localTime(existing.checkInTime)}.`,
      'ALREADY_RECORDED',
      card(member, existing.checkInTime),
    );
  }
}

/** Active services accept attendance; anything else needs an administrator's explicit choice. */
async function resolveService(user: AuthUser, serviceId: number | undefined, override: boolean) {
  const none = new AppError(409, 'No active service. Ask an administrator to activate one.', 'NO_ACTIVE_SERVICE');
  if (!serviceId) {
    const active = await prisma.service.findMany({ where: { status: 'ACTIVE' }, take: 2 });
    if (!active.length) throw none;
    if (active.length > 1) throw new AppError(409, 'Several services are active. Choose one.', 'SERVICE_REQUIRED');
    return { service: active[0], overridden: false };
  }
  const service = await prisma.service.findUnique({ where: { id: serviceId } });
  if (!service) throw notFound('Service');
  if (service.status === 'ACTIVE') return { service, overridden: false };
  if (override && service.status !== 'CANCELLED' && can(user.role, 'attendance.modify')) return { service, overridden: true };
  throw none;
}

export async function scan(req: Request, input: z.infer<typeof scanSchema>) {
  const member = await resolveToken(input.payload);
  const { service, overridden } = await resolveService(req.user!, input.serviceId, !!input.override);
  const record = await createRecord(member, service, overridden ? 'ADMIN' : 'QR', req.user!.id);
  await audit(req, 'ATTENDANCE_CREATED', 'attendance', record.id, `${member.memberId} checked in to "${service.name}" by QR`);
  return card(member, record.checkInTime);
}

const CLOCK_SKEW = 2 * 60_000;

/** A queued scan is only a claim: it is fully re-validated, and must fall inside the service's active window. */
export async function sync(req: Request, input: z.infer<typeof syncSchema>) {
  const results: { clientId: string; status: 'recorded' | 'duplicate' | 'rejected'; message: string; name?: string }[] = [];
  for (const item of input.scans) {
    try {
      const at = new Date(item.scannedAt);
      const service = await prisma.service.findUnique({ where: { id: item.serviceId } });
      const outside = new AppError(409, 'Scan time is outside the period this service was open.', 'OUTSIDE_SERVICE');
      if (!service || !['ACTIVE', 'COMPLETED'].includes(service.status) || !service.activatedAt) throw outside;
      if (at.getTime() > Date.now() + CLOCK_SKEW) throw outside;
      if (Date.now() - at.getTime() > env.OFFLINE_MAX_AGE_HOURS * 3_600_000) {
        throw new AppError(409, 'Queued scan is too old to accept.', 'EXPIRED');
      }
      if (at.getTime() < service.activatedAt.getTime() - CLOCK_SKEW) throw outside;
      if (service.completedAt && at.getTime() > service.completedAt.getTime() + CLOCK_SKEW) throw outside;

      const member = await resolveToken(item.payload);
      const record = await createRecord(member, service, 'QR', req.user!.id, at, true);
      await audit(req, 'ATTENDANCE_CREATED', 'attendance', record.id, `${member.memberId} checked in to "${service.name}" (offline sync)`);
      results.push({ clientId: item.clientId, status: 'recorded', message: 'Attendance recorded.', name: fullName(member) });
    } catch (e) {
      // Unexpected failures abort the request so the device keeps its queue and retries.
      if (!(e instanceof AppError)) throw e;
      const duplicate = e.code === 'ALREADY_RECORDED';
      if (!duplicate) await audit(req, 'OFFLINE_SCAN_REJECTED', 'attendance', null, `${e.code} (service ${item.serviceId}, scanned ${item.scannedAt})`);
      results.push({ clientId: item.clientId, status: duplicate ? 'duplicate' : 'rejected', message: e.message });
    }
  }
  return results;
}

export async function manual(req: Request, input: z.infer<typeof manualSchema>) {
  const member = await prisma.member.findUnique({ where: { id: input.memberId }, include: memberInclude });
  if (!member) throw notFound('Member');
  assertCanAttend(member);
  const { service, overridden } = await resolveService(req.user!, input.serviceId, true);
  const at = overridden && input.checkInTime ? new Date(input.checkInTime) : new Date();
  const record = await createRecord(member, service, overridden ? 'ADMIN' : 'MANUAL', req.user!.id, at);
  await audit(req, 'ATTENDANCE_MANUAL', 'attendance', record.id, `${member.memberId} marked present for "${service.name}" (${record.method})`);
  return card(member, record.checkInTime);
}

export async function correct(req: Request, id: number, input: z.infer<typeof correctionSchema>) {
  const record = await prisma.attendance.findUnique({ where: { id }, include: { member: true, service: true } });
  if (!record) throw notFound('Attendance record');
  const service = input.serviceId ? await prisma.service.findUnique({ where: { id: input.serviceId } }) : record.service;
  if (!service || service.status === 'CANCELLED') throw new AppError(400, 'Choose a valid service.', 'INVALID_SERVICE');
  const checkInTime = input.checkInTime ? new Date(input.checkInTime) : record.checkInTime;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.attendance.update({
        where: { id },
        data: { serviceId: service.id, attendanceDate: service.serviceDate, checkInTime, method: 'ADMIN' },
      });
      await audit(
        req, 'ATTENDANCE_MODIFIED', 'attendance', id,
        `${record.member.memberId}: "${record.service.name}" ${record.checkInTime.toISOString()} -> "${service.name}" ${checkInTime.toISOString()}. Reason: ${input.reason}`,
        { tx },
      );
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError(409, 'That member is already recorded for the chosen service.', 'ALREADY_RECORDED');
    throw e;
  }
}

export async function remove(req: Request, id: number, reason: string) {
  const record = await prisma.attendance.findUnique({ where: { id }, include: { member: true, service: true } });
  if (!record) throw notFound('Attendance record');
  await prisma.$transaction(async (tx) => {
    await tx.attendance.delete({ where: { id } });
    await audit(
      req, 'ATTENDANCE_DELETED', 'attendance', id,
      `${record.member.memberId} removed from "${record.service.name}" (was ${record.method} at ${record.checkInTime.toISOString()}). Reason: ${reason}`,
      { tx },
    );
  });
}

export function attendanceWhere(
  user: AuthUser,
  f: { q?: string; from?: string; to?: string; serviceId?: number; departmentId?: number; method?: AttendanceMethod },
): Prisma.AttendanceWhereInput {
  return {
    serviceId: f.serviceId,
    departmentId: scopeDepartment(user, f.departmentId),
    method: f.method,
    attendanceDate: f.from || f.to ? { gte: f.from ? toDate(f.from) : undefined, lte: f.to ? toDate(f.to) : undefined } : undefined,
    member: f.q ? { AND: memberSearch(f.q) } : undefined,
  };
}

export const listInclude = {
  member: { select: { id: true, memberId: true, firstName: true, middleName: true, lastName: true } },
  service: { select: { id: true, name: true } },
  department: { select: { name: true } },
  scanner: { select: { name: true } },
} satisfies Prisma.AttendanceInclude;

export async function list(user: AuthUser, query: z.infer<typeof attendanceQuery>, memberId?: number) {
  const where = { ...attendanceWhere(user, query), ...(memberId ? { memberId } : {}) };
  const [total, rows] = await Promise.all([
    prisma.attendance.count({ where }),
    prisma.attendance.findMany({
      where,
      include: listInclude,
      orderBy: [{ checkInTime: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return {
    items: rows.map((r) => ({ ...r, attendanceDate: ymd(r.attendanceDate) })),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/** Live figures for the scanner header. */
export async function serviceSummary(serviceId: number) {
  const [count, last] = await Promise.all([
    prisma.attendance.count({ where: { serviceId } }),
    prisma.attendance.findFirst({ where: { serviceId }, orderBy: { createdAt: 'desc' }, include: { member: { include: memberInclude } } }),
  ]);
  return { count, last: last ? card(last.member, last.checkInTime) : null };
}

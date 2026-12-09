import type { Request } from 'express';
import type { Member, Prisma } from '@prisma/client';
import { prisma } from '../utils/prisma.js';
import { env } from '../utils/env.js';
import { AppError, forbidden, notFound } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { localDate, toDate, ymd } from '../utils/dates.js';
import { scopeDepartment, type AuthUser } from '../utils/permissions.js';
import { parseImage } from '../utils/image.js';
import type { MemberInput, memberQuery } from '../validators/index.js';
import type { z } from 'zod';

const include = {
  department: { select: { id: true, name: true } },
  registeredBy: { select: { id: true, name: true } },
  photo: { select: { updatedAt: true } },
  qrCodes: { where: { status: 'ACTIVE' }, select: { generatedAt: true } },
} satisfies Prisma.MemberInclude;
type Loaded = Prisma.MemberGetPayload<{ include: typeof include }>;

const SENSITIVE = [
  'dateOfBirth', 'address', 'digitalAddress', 'emergencyContactName', 'emergencyContactPhone',
  'emergencyContactRelationship', 'notes', 'alternativePhone', 'maritalStatus',
] as const;

export function serializeMember(m: Loaded, viewer: AuthUser) {
  const { photo, qrCodes, ...rest } = m;
  const out: Record<string, unknown> = {
    ...rest,
    dateOfBirth: ymd(m.dateOfBirth),
    dateJoined: ymd(m.dateJoined),
    dateBaptized: ymd(m.dateBaptized),
    registrationDate: ymd(m.registrationDate),
    photoVersion: photo ? photo.updatedAt.getTime() : null,
    qrActive: qrCodes.length > 0,
  };
  if (viewer.role === 'VIEWER') for (const key of SENSITIVE) delete out[key];
  return out;
}

/** Loads a member the viewer is allowed to see. Out-of-scope members look like they don't exist. */
export async function findVisibleMember(id: number, viewer: AuthUser) {
  const member = await prisma.member.findUnique({ where: { id }, include });
  const departmentId = scopeDepartment(viewer);
  if (!member || (departmentId !== undefined && member.departmentId !== departmentId)) throw notFound('Member');
  return member;
}

export function memberSearch(q: string): Prisma.MemberWhereInput[] {
  return q
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .map((term) => ({
      OR: [
        { firstName: { contains: term } },
        { middleName: { contains: term } },
        { lastName: { contains: term } },
        { memberId: { contains: term } },
        { phone: { contains: term } },
        { email: { contains: term } },
        { department: { name: { contains: term } } },
      ],
    }));
}

export async function listMembers(viewer: AuthUser, query: z.infer<typeof memberQuery>) {
  const departmentId = scopeDepartment(viewer, query.departmentId);
  const where: Prisma.MemberWhereInput = {
    deletedAt: query.archived === 'true' && viewer.role !== 'DEPARTMENT_LEADER' ? { not: null } : null,
    departmentId,
    gender: query.gender,
    membershipStatus: query.membershipStatus,
    baptismStatus: query.baptismStatus,
    isWorker: query.isWorker ? query.isWorker === 'true' : undefined,
    dateJoined:
      query.joinedFrom || query.joinedTo
        ? { gte: query.joinedFrom ? toDate(query.joinedFrom) : undefined, lte: query.joinedTo ? toDate(query.joinedTo) : undefined }
        : undefined,
    AND: query.q ? memberSearch(query.q) : undefined,
  };
  const orderBy: Prisma.MemberOrderByWithRelationInput[] =
    query.sort === 'name'
      ? [{ lastName: query.order }, { firstName: query.order }, { id: 'asc' }]
      : [{ [query.sort]: query.order }, { id: query.order }];

  const [total, rows] = await Promise.all([
    prisma.member.count({ where }),
    prisma.member.findMany({ where, include, orderBy, skip: (query.page - 1) * query.pageSize, take: query.pageSize }),
  ]);
  return { items: rows.map((m) => serializeMember(m, viewer)), total, page: query.page, pageSize: query.pageSize };
}

/** Minimal fields for the manual check-in search (attendance officers). */
export async function lookupMembers(q: string) {
  if (q.trim().length < 2) return [];
  return prisma.member.findMany({
    where: { deletedAt: null, membershipStatus: 'ACTIVE', AND: memberSearch(q) },
    select: { id: true, memberId: true, firstName: true, middleName: true, lastName: true, department: { select: { name: true } } },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    take: 10,
  });
}

async function assertDepartment(departmentId: number | null | undefined, current?: number | null) {
  if (!departmentId || departmentId === current) return;
  const department = await prisma.department.findUnique({ where: { id: departmentId } });
  if (!department || department.status !== 'ACTIVE') {
    throw new AppError(400, 'Choose an active department.', 'INVALID_DEPARTMENT');
  }
}

const toData = (input: MemberInput) => ({
  ...input,
  dateOfBirth: input.dateOfBirth ? toDate(input.dateOfBirth) : null,
  dateJoined: input.dateJoined ? toDate(input.dateJoined) : null,
  dateBaptized: input.dateBaptized ? toDate(input.dateBaptized) : null,
});

export const formatMemberId = (n: number) => `${env.MEMBER_ID_PREFIX}-${String(n).padStart(6, '0')}`;
export const fullName = (m: Pick<Member, 'firstName' | 'middleName' | 'lastName'>) =>
  [m.firstName, m.middleName, m.lastName].filter(Boolean).join(' ');

export async function createMember(req: Request, input: MemberInput) {
  await assertDepartment(input.departmentId);
  // The counter row is locked until commit, so concurrent registrations can't collide.
  const created = await prisma.$transaction(async (tx) => {
    const counter = await tx.counter.update({ where: { name: 'member_id' }, data: { value: { increment: 1 } } });
    const member = await tx.member.create({
      data: {
        ...toData(input),
        memberId: formatMemberId(counter.value),
        registrationDate: toDate(localDate()),
        registeredById: req.user!.id,
      },
      include,
    });
    await audit(req, 'MEMBER_CREATED', 'member', member.id, `Registered ${fullName(member)} (${member.memberId})`, { tx });
    return member;
  });
  return serializeMember(created, req.user!);
}

export async function updateMember(req: Request, id: number, input: MemberInput) {
  const existing = await findVisibleMember(id, req.user!);
  if (existing.deletedAt) throw new AppError(409, 'Restore this member before editing.', 'ARCHIVED');
  await assertDepartment(input.departmentId, existing.departmentId);

  const data = toData(input);
  const changed = Object.entries(data)
    .filter(([key, value]) => {
      const before = (existing as Record<string, unknown>)[key];
      const norm = (v: unknown) => (v instanceof Date ? v.getTime() : (v ?? null));
      return value !== undefined && norm(value) !== norm(before);
    })
    .map(([key]) => key);

  const member = await prisma.member.update({ where: { id }, data, include });
  const deactivated = existing.membershipStatus === 'ACTIVE' && member.membershipStatus !== 'ACTIVE';
  await audit(
    req,
    deactivated ? 'MEMBER_DEACTIVATED' : 'MEMBER_UPDATED',
    'member',
    id,
    `${member.memberId}: changed ${changed.join(', ') || 'nothing'}`,
  );
  return serializeMember(member, req.user!);
}

export async function setMemberStatus(req: Request, id: number, active: boolean) {
  const existing = await findVisibleMember(id, req.user!);
  if (existing.deletedAt) throw new AppError(409, 'This member is archived.', 'ARCHIVED');
  const member = await prisma.member.update({ where: { id }, data: { membershipStatus: active ? 'ACTIVE' : 'INACTIVE' }, include });
  await audit(req, active ? 'MEMBER_ACTIVATED' : 'MEMBER_DEACTIVATED', 'member', id, `${member.memberId} ${active ? 'activated' : 'deactivated'}`);
  return serializeMember(member, req.user!);
}

export async function archiveMember(req: Request, id: number) {
  const member = await findVisibleMember(id, req.user!);
  await prisma.$transaction(async (tx) => {
    await tx.member.update({ where: { id }, data: { deletedAt: new Date(), membershipStatus: 'INACTIVE' } });
    await tx.memberQrCode.updateMany({
      where: { memberId: id, status: 'ACTIVE' },
      data: { status: 'REVOKED', revokedAt: new Date(), activeMemberId: null, tokenEncrypted: null },
    });
    await audit(req, 'MEMBER_ARCHIVED', 'member', id, `Archived ${member.memberId}`, { tx });
  });
}

export async function restoreMember(req: Request, id: number) {
  const member = await findVisibleMember(id, req.user!);
  await prisma.member.update({ where: { id }, data: { deletedAt: null } });
  await audit(req, 'MEMBER_RESTORED', 'member', id, `Restored ${member.memberId}`);
}

export async function setPhoto(req: Request, id: number, dataUrl: string) {
  const member = await findVisibleMember(id, req.user!);
  const image = parseImage(dataUrl);
  await prisma.memberPhoto.upsert({ where: { memberId: id }, create: { memberId: id, ...image }, update: image });
  await audit(req, 'MEMBER_UPDATED', 'member', id, `${member.memberId}: photo updated`);
}

export async function getPhoto(id: number, viewer: AuthUser) {
  // Officers need photos to confirm identity at the door.
  if (viewer.role !== 'ATTENDANCE_OFFICER') await findVisibleMember(id, viewer);
  const photo = await prisma.memberPhoto.findUnique({ where: { memberId: id } });
  if (!photo) throw notFound('Photo');
  return photo;
}

export async function memberStats(id: number, viewer: AuthUser) {
  const member = await findVisibleMember(id, viewer);
  const today = localDate();
  const joined = ymd(member.dateJoined) ?? ymd(member.registrationDate)!;
  const registered = ymd(member.registrationDate)!;
  // Only count services held since the church began tracking this member.
  const since = joined > registered ? joined : registered;
  const held: Prisma.ServiceWhereInput = {
    status: { in: ['ACTIVE', 'COMPLETED'] },
    serviceDate: { gte: toDate(since), lte: toDate(today) },
  };
  const [total, month, year, last, eligible, attendedEligible] = await Promise.all([
    prisma.attendance.count({ where: { memberId: id } }),
    prisma.attendance.count({ where: { memberId: id, attendanceDate: { gte: toDate(`${today.slice(0, 7)}-01`), lte: toDate(today) } } }),
    prisma.attendance.count({ where: { memberId: id, attendanceDate: { gte: toDate(`${today.slice(0, 4)}-01-01`), lte: toDate(today) } } }),
    prisma.attendance.findFirst({ where: { memberId: id }, orderBy: { checkInTime: 'desc' }, include: { service: { select: { name: true } } } }),
    prisma.service.count({ where: held }),
    prisma.attendance.count({ where: { memberId: id, service: held } }),
  ]);
  return {
    total,
    thisMonth: month,
    thisYear: year,
    percentage: eligible ? Math.round((attendedEligible / eligible) * 100) : null,
    last: last ? { at: last.checkInTime, service: last.service.name } : null,
  };
}

export function assertNotLeaderWithoutDepartment(viewer: AuthUser) {
  if (viewer.role === 'DEPARTMENT_LEADER' && !viewer.departmentId) throw forbidden('No department is assigned to your account.');
}

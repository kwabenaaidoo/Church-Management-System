import { Prisma, type MembershipStatus } from '@prisma/client';
import type { z } from 'zod';
import { prisma } from '../utils/prisma.js';
import { addDays, lastMonths, localDate, toDate, ymd } from '../utils/dates.js';
import { scopeDepartment, type AuthUser } from '../utils/permissions.js';
import type { dashboardQuery } from '../validators/index.js';

type Filters = z.infer<typeof dashboardQuery>;

function scopes(user: AuthUser, f: Filters) {
  const departmentId = scopeDepartment(user, f.departmentId);
  const memberStatus = f.memberStatus as MembershipStatus | undefined;
  return {
    date: f.date ?? localDate(),
    departmentId,
    members: { deletedAt: null, departmentId, membershipStatus: memberStatus } satisfies Prisma.MemberWhereInput,
    attendance: {
      departmentId,
      serviceId: f.serviceId,
      member: memberStatus ? { membershipStatus: memberStatus } : undefined,
    } satisfies Prisma.AttendanceWhereInput,
  };
}

export async function statistics(user: AuthUser, f: Filters) {
  const s = scopes(user, f);
  const day = toDate(s.date);
  const current = f.serviceId
    ? await prisma.service.findUnique({ where: { id: f.serviceId } })
    : await prisma.service.findFirst({ where: { status: 'ACTIVE' }, orderBy: [{ activatedAt: 'desc' }] });

  const [total, byStatus, byGender, departments, today, currentCount, newMembers, perService] = await Promise.all([
    prisma.member.count({ where: s.members }),
    prisma.member.groupBy({ by: ['membershipStatus'], where: s.members, _count: true }),
    prisma.member.groupBy({ by: ['gender'], where: s.members, _count: true }),
    prisma.department.count({ where: { status: 'ACTIVE', id: s.departmentId } }),
    prisma.attendance.count({ where: { ...s.attendance, attendanceDate: day } }),
    current ? prisma.attendance.count({ where: { ...s.attendance, serviceId: current.id } }) : 0,
    prisma.member.count({
      where: { ...s.members, registrationDate: { gt: toDate(addDays(s.date, -30)), lte: day } },
    }),
    prisma.attendance.groupBy({
      by: ['serviceId'],
      where: { ...s.attendance, attendanceDate: { gt: toDate(addDays(s.date, -90)), lte: day } },
      _count: true,
    }),
  ]);

  const active = byStatus.find((r) => r.membershipStatus === 'ACTIVE')?._count ?? 0;
  const gender = (g: string) => byGender.find((r) => r.gender === g)?._count ?? 0;
  return {
    date: s.date,
    totalMembers: total,
    activeMembers: active,
    inactiveMembers: total - active,
    totalDepartments: departments,
    todayAttendance: today,
    currentService: current ? { id: current.id, name: current.name, attendance: currentCount } : null,
    averageAttendance: perService.length ? Math.round(perService.reduce((sum, r) => sum + r._count, 0) / perService.length) : 0,
    newMembers,
    maleMembers: gender('MALE'),
    femaleMembers: gender('FEMALE'),
  };
}

export async function charts(user: AuthUser, f: Filters) {
  const s = scopes(user, f);
  const months = lastMonths(s.date, 12);
  const yearStart = `${months[0]}-01`;

  const [daily, byDept, departments, joined] = await Promise.all([
    prisma.attendance.groupBy({
      by: ['attendanceDate'],
      where: { ...s.attendance, attendanceDate: { gte: toDate(yearStart), lte: toDate(s.date) } },
      _count: true,
    }),
    prisma.attendance.groupBy({
      by: ['departmentId'],
      where: { ...s.attendance, attendanceDate: { gt: toDate(addDays(s.date, -30)), lte: toDate(s.date) } },
      _count: true,
    }),
    prisma.department.findMany({ select: { id: true, name: true } }),
    // Grouped in SQL so member rows never leave the database.
    prisma.$queryRaw<{ month: string; total: bigint | number }[]>(Prisma.sql`
      SELECT DATE_FORMAT(COALESCE(date_joined, registration_date), '%Y-%m') AS month, COUNT(*) AS total
      FROM members
      WHERE deleted_at IS NULL
        AND COALESCE(date_joined, registration_date) <= ${s.date}
        ${s.departmentId === undefined ? Prisma.empty : Prisma.sql`AND department_id = ${s.departmentId}`}
        ${f.memberStatus ? Prisma.sql`AND membership_status = ${f.memberStatus}` : Prisma.empty}
      GROUP BY month`),
  ]);

  const perDay = new Map(daily.map((r) => [ymd(r.attendanceDate)!, r._count]));
  const last30 = Array.from({ length: 30 }, (_, i) => {
    const date = addDays(s.date, i - 29);
    return { date, count: perDay.get(date) ?? 0 };
  });
  const monthly = months.map((month) => ({
    month,
    count: [...perDay].filter(([d]) => d.startsWith(month)).reduce((sum, [, n]) => sum + n, 0),
  }));
  let running = joined.filter((r) => r.month < months[0]).reduce((sum, r) => sum + Number(r.total), 0);
  const growth = months.map((month) => {
    const added = Number(joined.find((r) => r.month === month)?.total ?? 0);
    running += added;
    return { month, total: running, added };
  });
  const names = new Map(departments.map((d) => [d.id, d.name]));
  return {
    last7: last30.slice(-7),
    last30,
    monthly,
    byDepartment: byDept
      .map((r) => ({ name: r.departmentId ? (names.get(r.departmentId) ?? 'Unknown') : 'No department', count: r._count }))
      .sort((a, b) => b.count - a.count),
    growth,
  };
}

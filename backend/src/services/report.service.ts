import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { z } from 'zod';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/errors.js';
import { addDays, localDate, localTime, toDate, ymd } from '../utils/dates.js';
import { scopeDepartment, type AuthUser } from '../utils/permissions.js';
import { attendanceWhere, listInclude } from './attendance.service.js';
import { fullName } from './member.service.js';
import type { reportQuery } from '../validators/index.js';

export interface Report {
  title: string;
  subtitle: string;
  summary: [string, string | number][];
  columns: string[];
  rows: (string | number)[][];
  totalRows: number;
}
type Query = z.infer<typeof reportQuery>;
const MAX_ROWS = { json: 200, csv: 50_000, xlsx: 50_000, pdf: 5_000 };

export function resolveRange(q: Pick<Query, 'period' | 'date' | 'from' | 'to'>) {
  const date = q.date ?? localDate();
  if (q.period === 'custom') {
    if (!q.from || !q.to || q.from > q.to) throw new AppError(400, 'Choose a valid date range.', 'INVALID_RANGE');
    return { from: q.from, to: q.to };
  }
  if (q.period === 'daily') return { from: date, to: date };
  if (q.period === 'weekly') {
    const from = addDays(date, -toDate(date).getUTCDay()); // weeks start on Sunday
    return { from, to: addDays(from, 6) };
  }
  if (q.period === 'yearly') return { from: `${date.slice(0, 4)}-01-01`, to: `${date.slice(0, 4)}-12-31` };
  const [y, m] = date.split('-').map(Number);
  return { from: `${date.slice(0, 7)}-01`, to: ymd(new Date(Date.UTC(y, m, 0)))! };
}

function limit(total: number, format: Query['format']) {
  if (format !== 'json' && total > MAX_ROWS[format]) {
    throw new AppError(413, `Too many rows (${total}) for ${format.toUpperCase()}. Narrow the date range or filters.`, 'TOO_LARGE');
  }
  return MAX_ROWS[format];
}

export async function attendanceReport(user: AuthUser, q: Query): Promise<Report> {
  const { from, to } = resolveRange(q);
  const where = attendanceWhere(user, { from, to, serviceId: q.serviceId, departmentId: q.departmentId });
  const [total, byMethod, services, members] = await Promise.all([
    prisma.attendance.count({ where }),
    prisma.attendance.groupBy({ by: ['method'], where, _count: true }),
    prisma.attendance.groupBy({ by: ['serviceId'], where, _count: true }),
    prisma.attendance.groupBy({ by: ['memberId'], where }),
  ]);
  const rows = await prisma.attendance.findMany({
    where, include: listInclude, orderBy: [{ checkInTime: 'desc' }], take: limit(total, q.format),
  });
  const method = (m: string) => byMethod.find((r) => r.method === m)?._count ?? 0;
  return {
    title: 'Attendance report',
    subtitle: `${from} to ${to}`,
    summary: [
      ['Check-ins', total],
      ['Unique members', members.length],
      ['Services with attendance', services.length],
      ['Average per service', services.length ? Math.round(total / services.length) : 0],
      ['By QR / Manual / Admin', `${method('QR')} / ${method('MANUAL')} / ${method('ADMIN')}`],
    ],
    columns: ['Member ID', 'Member', 'Department', 'Service', 'Date', 'Time', 'Method', 'Recorded by'],
    rows: rows.map((r) => [
      r.member.memberId, fullName(r.member), r.department?.name ?? '', r.service.name,
      ymd(r.attendanceDate)!, localTime(r.checkInTime), r.method, r.scanner?.name ?? '',
    ]),
    totalRows: total,
  };
}

export async function memberReport(user: AuthUser, q: Query): Promise<Report> {
  const { from, to } = resolveRange(q);
  const departmentId = scopeDepartment(user, q.departmentId);
  const where = { deletedAt: null, departmentId };
  const [total, active, added, byDepartment, departments] = await Promise.all([
    prisma.member.count({ where }),
    prisma.member.count({ where: { ...where, membershipStatus: 'ACTIVE' } }),
    prisma.member.count({ where: { ...where, registrationDate: { gte: toDate(from), lte: toDate(to) } } }),
    prisma.member.groupBy({ by: ['departmentId'], where, _count: true }),
    prisma.department.findMany(),
  ]);
  const rows = await prisma.member.findMany({
    where, include: { department: true }, orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }], take: limit(total, q.format),
  });
  return {
    title: 'Member report',
    subtitle: `New members counted from ${from} to ${to}`,
    summary: [
      ['Total members', total],
      ['Active', active],
      ['Inactive', total - active],
      ['New in period', added],
      ...byDepartment
        .map((r): [string, number] => [departments.find((d) => d.id === r.departmentId)?.name ?? 'No department', r._count])
        .sort((a, b) => b[1] - a[1]),
    ],
    columns: ['Member ID', 'Name', 'Gender', 'Phone', 'Department', 'Status', 'Registered'],
    rows: rows.map((m) => [
      m.memberId, fullName(m), m.gender, m.phone ?? '', m.department?.name ?? '', m.membershipStatus, ymd(m.registrationDate)!,
    ]),
    totalRows: total,
  };
}

export async function departmentReport(user: AuthUser, q: Query): Promise<Report> {
  const { from, to } = resolveRange(q);
  const departmentId = scopeDepartment(user, q.departmentId);
  const end = to < localDate() ? to : localDate();
  const held = { status: { in: ['ACTIVE', 'COMPLETED'] as ('ACTIVE' | 'COMPLETED')[] }, serviceDate: { gte: toDate(from), lte: toDate(end) } };
  const [departments, sizes, attended, services] = await Promise.all([
    prisma.department.findMany({ where: { id: departmentId }, orderBy: { name: 'asc' } }),
    prisma.member.groupBy({ by: ['departmentId'], where: { deletedAt: null, membershipStatus: 'ACTIVE' }, _count: true }),
    prisma.attendance.groupBy({ by: ['departmentId'], where: { departmentId, service: held }, _count: true }),
    prisma.service.count({ where: held }),
  ]);
  const rows = departments.map((d) => {
    const size = sizes.find((r) => r.departmentId === d.id)?._count ?? 0;
    const count = attended.find((r) => r.departmentId === d.id)?._count ?? 0;
    // Capped: members who have since left can push historical attendance above today's size.
    const percentage = size && services ? Math.min(100, Math.round((count / (size * services)) * 100)) : 0;
    return [d.name, size, count, `${percentage}%`];
  });
  return {
    title: 'Department report',
    subtitle: `${from} to ${to}`,
    summary: [['Services held', services], ['Departments', departments.length]],
    columns: ['Department', 'Active members', 'Check-ins', 'Attendance %'],
    rows,
    totalRows: rows.length,
  };
}

/** Stops spreadsheet programs treating user-entered text as a formula. */
export const safeCell = (v: string | number) => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const csvLine = (cells: (string | number)[]) => cells.map((c) => `"${String(safeCell(c)).replace(/"/g, '""')}"`).join(',');

export const toCsv = (r: Report) => '﻿' + [r.columns, ...r.rows].map(csvLine).join('\r\n');

export async function toXlsx(r: Report, church: string) {
  const book = new ExcelJS.Workbook();
  const summary = book.addWorksheet('Summary');
  summary.addRows([[church], [r.title], [r.subtitle], [], ...r.summary.map(([k, v]) => [safeCell(k), v])]);
  summary.getColumn(1).width = 32;
  summary.getColumn(2).width = 20;
  const data = book.addWorksheet('Data', { views: [{ state: 'frozen', ySplit: 1 }] });
  data.addRow(r.columns).font = { bold: true };
  r.rows.forEach((row) => data.addRow(row.map(safeCell)));
  data.columns.forEach((c) => (c.width = 22));
  return Buffer.from(await book.xlsx.writeBuffer());
}

export function toPdf(r: Report, church: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);

    doc.fontSize(16).font('Helvetica-Bold').text(church);
    doc.fontSize(13).text(r.title);
    doc.fontSize(9).font('Helvetica').text(r.subtitle).moveDown();
    r.summary.forEach(([k, v]) => doc.text(`${k}: ${v}`));
    doc.moveDown();

    const width = (doc.page.width - 72) / r.columns.length;
    const drawRow = (cells: (string | number)[], bold: boolean) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      const y = doc.y;
      cells.forEach((cell, i) =>
        doc.text(String(cell), 36 + i * width, y, { width: width - 6, height: 11, ellipsis: true, lineBreak: false }),
      );
      doc.x = 36;
      doc.y = y + 14;
    };
    drawRow(r.columns, true);
    for (const row of r.rows) {
      if (doc.y > doc.page.height - 50) {
        doc.addPage();
        drawRow(r.columns, true);
      }
      drawRow(row, false);
    }
    doc.end();
  });
}

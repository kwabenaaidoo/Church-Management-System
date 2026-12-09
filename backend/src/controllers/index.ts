// Thin HTTP layer: validate input, call a service, shape the response.
import type { Request, Response } from 'express';
import { prisma } from '../utils/prisma.js';
import { notFound } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { parseImage } from '../utils/image.js';
import { localDate } from '../utils/dates.js';
import * as members from '../services/member.service.js';
import * as qr from '../services/qr.service.js';
import * as attendance from '../services/attendance.service.js';
import * as church from '../services/church.service.js';
import * as users from '../services/user.service.js';
import * as dashboard from '../services/dashboard.service.js';
import * as reports from '../services/report.service.js';
import * as v from '../validators/index.js';

type Handler = (req: Request, res: Response) => Promise<void>;
/** Wraps a function returning data into the standard success envelope. */
const ok =
  (fn: (req: Request) => Promise<unknown>, status = 200): Handler =>
  async (req, res) => {
    const data = await fn(req);
    res.status(status).json({ success: true, data: data ?? null });
  };
const id = (req: Request) => v.idParam.parse(req.params).id;

export const member = {
  list: ok(async (req) => {
    members.assertNotLeaderWithoutDepartment(req.user!);
    return members.listMembers(req.user!, v.memberQuery.parse(req.query));
  }),
  lookup: ok((req) => members.lookupMembers(String(req.query.q ?? '').slice(0, 100))),
  get: ok(async (req) => members.serializeMember(await members.findVisibleMember(id(req), req.user!), req.user!)),
  create: ok((req) => members.createMember(req, v.memberSchema.parse(req.body)), 201),
  update: ok((req) => members.updateMember(req, id(req), v.memberSchema.parse(req.body))),
  activate: ok((req) => members.setMemberStatus(req, id(req), true)),
  deactivate: ok((req) => members.setMemberStatus(req, id(req), false)),
  archive: ok((req) => members.archiveMember(req, id(req))),
  restore: ok((req) => members.restoreMember(req, id(req))),
  stats: ok((req) => members.memberStats(id(req), req.user!)),
  setPhoto: ok((req) => members.setPhoto(req, id(req), v.imageSchema.parse(req.body).dataUrl)),
  photo: (async (req, res) => {
    const photo = await members.getPhoto(id(req), req.user!);
    res.set('Cache-Control', 'private, max-age=3600').type(photo.mimeType).send(Buffer.from(photo.data));
  }) as Handler,
};

export const qrCode = {
  get: ok((req) => qr.getQr(req, id(req))),
  generate: ok((req) => qr.generateQr(req, id(req)), 201),
  regenerate: ok((req) => qr.regenerateQr(req, id(req)), 201),
  revoke: ok((req) => qr.revokeQr(req, id(req))),
};

export const attend = {
  scan: ok((req) => attendance.scan(req, v.scanSchema.parse(req.body)), 201),
  sync: ok((req) => attendance.sync(req, v.syncSchema.parse(req.body))),
  manual: ok((req) => attendance.manual(req, v.manualSchema.parse(req.body)), 201),
  list: ok((req) => attendance.list(req.user!, v.attendanceQuery.parse(req.query))),
  forMember: ok(async (req) => {
    const memberId = v.idParam.parse({ id: req.params.memberId }).id;
    await members.findVisibleMember(memberId, req.user!);
    return attendance.list(req.user!, { ...v.attendanceQuery.parse(req.query), departmentId: undefined }, memberId);
  }),
  summary: ok((req) => attendance.serviceSummary(id(req))),
  correct: ok((req) => attendance.correct(req, id(req), v.correctionSchema.parse(req.body))),
  remove: ok((req) => attendance.remove(req, id(req), v.deleteAttendanceSchema.parse(req.body).reason)),
};

export const service = {
  list: ok((req) => church.listServices(req.user!, v.serviceQuery.parse(req.query))),
  create: ok((req) => church.createService(req, v.serviceSchema.parse(req.body)), 201),
  update: ok((req) => church.updateService(req, id(req), v.serviceSchema.parse(req.body))),
  remove: ok((req) => church.deleteService(req, id(req))),
};

export const department = {
  list: ok((req) => church.listDepartments(req.user!)),
  create: ok((req) => church.createDepartment(req, v.departmentSchema.parse(req.body)), 201),
  update: ok((req) => church.updateDepartment(req, id(req), v.departmentSchema.parse(req.body))),
  remove: ok((req) => church.deleteDepartment(req, id(req))),
};

export const user = {
  list: ok(() => users.listUsers()),
  create: ok((req) => users.createUser(req, v.userSchema.parse(req.body)), 201),
  update: ok((req) => users.updateUser(req, id(req), v.userSchema.parse(req.body))),
  resetPassword: ok((req) => users.resetUserPassword(req, id(req))),
};

export const dash = {
  statistics: ok((req) => dashboard.statistics(req.user!, v.dashboardQuery.parse(req.query))),
  attendance: ok((req) => dashboard.charts(req.user!, v.dashboardQuery.parse(req.query))),
};

const BUILDERS = { attendance: reports.attendanceReport, members: reports.memberReport, departments: reports.departmentReport };
const MIME = {
  csv: 'text/csv; charset=utf-8',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

export const report: Handler = async (req, res) => {
  const type = req.params.type as keyof typeof BUILDERS;
  if (!Object.hasOwn(BUILDERS, type)) throw notFound('Report');
  const query = v.reportQuery.parse(req.query);
  members.assertNotLeaderWithoutDepartment(req.user!);
  const data = await BUILDERS[type](req.user!, query);
  if (query.format === 'json') {
    res.json({ success: true, data });
    return;
  }
  const church = (await prisma.setting.findUnique({ where: { id: 1 }, select: { churchName: true } }))?.churchName ?? 'Church';
  const body =
    query.format === 'csv' ? reports.toCsv(data) : query.format === 'xlsx' ? await reports.toXlsx(data, church) : await reports.toPdf(data, church);
  await audit(req, 'REPORT_EXPORTED', 'report', type, `${data.title} (${data.subtitle}) as ${query.format}`);
  res.attachment(`${type}-report-${localDate()}.${query.format}`).type(MIME[query.format]).send(body);
};

export const auditLog = {
  list: ok(async (req) => {
    const q = v.auditQuery.parse(req.query);
    const where = { action: q.action, entity: q.entity };
    const [total, items] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        include: { user: { select: { name: true, email: true } } },
        orderBy: { id: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }),
};

export const settings = {
  get: ok(async () => {
    const s = await prisma.setting.findUnique({ where: { id: 1 }, select: { churchName: true, logoMimeType: true, updatedAt: true } });
    return { churchName: s?.churchName ?? 'My Church', logoVersion: s?.logoMimeType ? s.updatedAt.getTime() : null };
  }),
  logo: (async (_req, res) => {
    const s = await prisma.setting.findUnique({ where: { id: 1 } });
    if (!s?.logoData || !s.logoMimeType) throw notFound('Logo');
    res.set('Cache-Control', 'public, max-age=300').type(s.logoMimeType).send(Buffer.from(s.logoData));
  }) as Handler,
  update: ok(async (req) => {
    const input = v.settingsSchema.parse(req.body);
    const logo =
      input.logo === undefined ? {} : input.logo === null ? { logoData: null, logoMimeType: null } : (() => {
        const image = parseImage(input.logo);
        return { logoData: image.data, logoMimeType: image.mimeType };
      })();
    const data = { churchName: input.churchName, ...logo };
    await prisma.setting.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
    await audit(req, 'SETTINGS_UPDATED', 'settings', 1, `Church name/logo updated`);
  }),
};

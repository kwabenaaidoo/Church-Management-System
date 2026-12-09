import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../utils/env.js';
import { authenticate, requirePasswordChanged, requirePermission as allow } from '../middleware/auth.js';
import * as auth from '../controllers/auth.controller.js';
import * as c from '../controllers/index.js';

const limiter = (windowMinutes: number, limit: number, skipSuccessfulRequests = false) =>
  rateLimit({
    windowMs: windowMinutes * 60_000,
    limit,
    skipSuccessfulRequests,
    skip: () => env.NODE_ENV === 'test',
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests. Please wait a moment.', code: 'RATE_LIMITED' },
  });

export const api = Router();
api.use(limiter(1, 600));

// ---- Public ----
api.get('/settings', c.settings.get);
api.get('/settings/logo', c.settings.logo);
api.post('/auth/login', limiter(15, 20, true), auth.login);
api.post('/auth/refresh', auth.refresh);
api.post('/auth/logout', auth.logout);
api.post('/auth/forgot-password', limiter(60, 5), auth.forgotPassword);
api.post('/auth/reset-password', limiter(60, 10), auth.resetPassword);

// ---- Authenticated (allowed even while a password change is pending) ----
api.use(authenticate);
api.get('/auth/me', auth.me);
api.post('/auth/change-password', limiter(15, 20, true), auth.changePassword);

api.use(requirePasswordChanged);

api.get('/members', allow('members.read'), c.member.list);
api.get('/members/lookup', allow('members.lookup'), c.member.lookup);
api.post('/members', allow('members.write'), c.member.create);
api.get('/members/:id', allow('members.read'), c.member.get);
api.put('/members/:id', allow('members.write'), c.member.update);
api.delete('/members/:id', allow('members.write'), c.member.archive);
api.post('/members/:id/restore', allow('members.write'), c.member.restore);
api.post('/members/:id/activate', allow('members.write'), c.member.activate);
api.post('/members/:id/deactivate', allow('members.write'), c.member.deactivate);
api.get('/members/:id/stats', allow('members.read'), c.member.stats);
api.get('/members/:id/photo', allow('members.read', 'members.lookup'), c.member.photo);
api.put('/members/:id/photo', allow('members.write'), c.member.setPhoto);

api.get('/members/:id/qr', allow('qr.manage'), c.qrCode.get);
api.post('/members/:id/qr', allow('qr.manage'), c.qrCode.generate);
api.post('/members/:id/qr/regenerate', allow('qr.manage'), c.qrCode.regenerate);
api.post('/members/:id/qr/revoke', allow('qr.manage'), c.qrCode.revoke);

api.post('/attendance/scan', allow('attendance.record'), c.attend.scan);
api.post('/attendance/sync', allow('attendance.record'), c.attend.sync);
api.post('/attendance/manual', allow('attendance.record'), c.attend.manual);
api.get('/attendance', allow('attendance.read'), c.attend.list);
api.get('/attendance/member/:memberId', allow('members.read'), c.attend.forMember);
api.put('/attendance/:id', allow('attendance.modify'), c.attend.correct);
api.delete('/attendance/:id', allow('attendance.modify'), c.attend.remove);

api.get('/services', allow('services.read'), c.service.list);
api.get('/services/:id/summary', allow('attendance.record'), c.attend.summary);
api.post('/services', allow('services.write'), c.service.create);
api.put('/services/:id', allow('services.write'), c.service.update);
api.delete('/services/:id', allow('services.write'), c.service.remove);

api.get('/departments', allow('departments.read'), c.department.list);
api.post('/departments', allow('departments.write'), c.department.create);
api.put('/departments/:id', allow('departments.write'), c.department.update);
api.delete('/departments/:id', allow('departments.write'), c.department.remove);

api.get('/dashboard/statistics', allow('dashboard.read'), c.dash.statistics);
api.get('/dashboard/attendance', allow('dashboard.read'), c.dash.attendance);
api.get('/reports/:type', allow('reports.read'), c.report);

api.get('/users', allow('users.manage'), c.user.list);
api.post('/users', allow('users.manage'), c.user.create);
api.put('/users/:id', allow('users.manage'), c.user.update);
api.post('/users/:id/reset-password', allow('users.manage'), c.user.resetPassword);
api.get('/audit-logs', allow('audit.read'), c.auditLog.list);
api.put('/settings', allow('settings.manage'), c.settings.update);

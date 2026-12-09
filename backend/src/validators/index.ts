import { z } from 'zod';
import { localDate } from '../utils/dates.js';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const optional = <T extends z.ZodTypeAny>(schema: T) => z.preprocess(blankToNull, schema.nullish());
const text = (max: number) => optional(z.string().trim().max(max));
const required = (label: string, max: number) =>
  z.string({ required_error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max);

export const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD.')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, 'That date does not exist.');
const pastDate = optional(dateString.refine((s) => s <= localDate(), 'Date cannot be in the future.'));
const phone = optional(z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number.'));
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM.');
const id = z.coerce.number().int().positive();

export const idParam = z.object({ id });
export const password = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(128)
  .regex(/[A-Za-z]/, 'Password needs at least one letter.')
  .regex(/\d/, 'Password needs at least one number.');
const email = z.string().trim().toLowerCase().email('Enter a valid email address.').max(191);

export const loginSchema = z.object({ email, password: z.string().min(1, 'Password is required.').max(128) });
export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ token: z.string().min(20).max(200), password });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(128), newPassword: password });

export const MEMBERSHIP_STATUS = ['ACTIVE', 'INACTIVE', 'TRANSFERRED', 'DECEASED'] as const;

export const memberSchema = z
  .object({
    firstName: required('First name', 80),
    middleName: text(80),
    lastName: required('Last name', 80),
    gender: z.enum(['MALE', 'FEMALE'], { errorMap: () => ({ message: 'Select a gender.' }) }),
    dateOfBirth: pastDate,
    phone,
    alternativePhone: phone,
    email: optional(email),
    address: text(500),
    digitalAddress: text(30),
    maritalStatus: optional(z.enum(['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED'])),
    membershipStatus: z.enum(MEMBERSHIP_STATUS).default('ACTIVE'),
    membershipCategory: z.enum(['ADULT', 'YOUTH', 'CHILD', 'NEW_CONVERT', 'ASSOCIATE']).default('ADULT'),
    dateJoined: pastDate,
    baptismStatus: z.enum(['BAPTIZED', 'NOT_BAPTIZED', 'UNKNOWN']).default('UNKNOWN'),
    dateBaptized: pastDate,
    branch: text(120),
    isWorker: z.boolean().default(false),
    occupation: text(120),
    departmentId: optional(id),
    emergencyContactName: text(160),
    emergencyContactPhone: phone,
    emergencyContactRelationship: text(60),
    notes: text(5000),
  })
  .strict()
  .superRefine((m, ctx) => {
    if (m.dateBaptized && m.baptismStatus !== 'BAPTIZED') {
      ctx.addIssue({ code: 'custom', path: ['dateBaptized'], message: 'Set baptism status to Baptized to record a date.' });
    }
    for (const field of ['dateJoined', 'dateBaptized'] as const) {
      if (m.dateOfBirth && m[field] && m[field]! < m.dateOfBirth) {
        ctx.addIssue({ code: 'custom', path: [field], message: 'Date cannot be before the date of birth.' });
      }
    }
  });
export type MemberInput = z.infer<typeof memberSchema>;

const page = z.coerce.number().int().min(1).default(1);
const pageSize = z.coerce.number().int().min(1).max(100).default(20);
const optionalId = optional(id).transform((v) => v ?? undefined);
const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess((v) => (v === '' ? undefined : v), s.optional());

export const memberQuery = z.object({
  page,
  pageSize,
  q: opt(z.string().trim().max(100)),
  gender: opt(z.enum(['MALE', 'FEMALE'])),
  departmentId: optionalId,
  membershipStatus: opt(z.enum(MEMBERSHIP_STATUS)),
  baptismStatus: opt(z.enum(['BAPTIZED', 'NOT_BAPTIZED', 'UNKNOWN'])),
  isWorker: opt(z.enum(['true', 'false'])),
  joinedFrom: opt(dateString),
  joinedTo: opt(dateString),
  archived: opt(z.enum(['true', 'false'])),
  sort: z.enum(['name', 'memberId', 'dateJoined', 'createdAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const attendanceQuery = z.object({
  page,
  pageSize,
  q: opt(z.string().trim().max(100)),
  from: opt(dateString),
  to: opt(dateString),
  serviceId: optionalId,
  departmentId: optionalId,
  method: opt(z.enum(['QR', 'MANUAL', 'ADMIN'])),
});

const qrPayload = z.string().min(1).max(200);
export const scanSchema = z.object({ payload: qrPayload, serviceId: id.optional(), override: z.boolean().optional() });
export const syncSchema = z.object({
  scans: z
    .array(z.object({ clientId: z.string().min(1).max(64), payload: qrPayload, serviceId: id, scannedAt: z.string().datetime() }))
    .min(1)
    .max(100),
});
export const manualSchema = z.object({ memberId: id, serviceId: id, checkInTime: z.string().datetime().optional() });
export const correctionSchema = z
  .object({
    serviceId: id.optional(),
    checkInTime: z.string().datetime().optional(),
    reason: required('Reason', 300),
  })
  .refine((v) => v.serviceId || v.checkInTime, 'Nothing to change.');
export const deleteAttendanceSchema = z.object({ reason: required('Reason', 300) });

export const SERVICE_STATUS = ['SCHEDULED', 'ACTIVE', 'COMPLETED', 'CANCELLED'] as const;
export const serviceSchema = z
  .object({
    name: required('Service name', 150),
    type: required('Type', 60).default('Sunday Service'),
    description: text(1000),
    serviceDate: dateString,
    startTime: time,
    endTime: optional(time),
    location: text(200),
    status: z.enum(SERVICE_STATUS).default('SCHEDULED'),
  })
  .refine((s) => !s.endTime || s.endTime > s.startTime, { path: ['endTime'], message: 'End time must be after start time.' });
export const serviceQuery = z.object({ page, pageSize, status: opt(z.enum(SERVICE_STATUS)), from: opt(dateString), to: opt(dateString) });

export const departmentSchema = z.object({
  name: required('Department name', 100),
  description: text(500),
  status: z.enum(['ACTIVE', 'DISABLED']).default('ACTIVE'),
});

const role = z.enum(['SUPER_ADMIN', 'ADMIN', 'ATTENDANCE_OFFICER', 'DEPARTMENT_LEADER', 'VIEWER']);
export const userSchema = z
  .object({
    name: required('Name', 120),
    email,
    role,
    departmentId: optional(id),
    status: z.enum(['ACTIVE', 'DISABLED']).default('ACTIVE'),
  })
  .refine((u) => u.role !== 'DEPARTMENT_LEADER' || u.departmentId, {
    path: ['departmentId'],
    message: 'Choose the department this leader oversees.',
  });

export const dashboardQuery = z.object({
  date: opt(dateString),
  serviceId: optionalId,
  departmentId: optionalId,
  memberStatus: opt(z.enum(MEMBERSHIP_STATUS)),
});

export const reportQuery = z.object({
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
  period: z.enum(['daily', 'weekly', 'monthly', 'yearly', 'custom']).default('monthly'),
  date: opt(dateString),
  from: opt(dateString),
  to: opt(dateString),
  departmentId: optionalId,
  serviceId: optionalId,
});

export const auditQuery = z.object({ page, pageSize, action: opt(z.string().max(60)), entity: opt(z.string().max(40)) });
export const imageSchema = z.object({ dataUrl: z.string().max(900_000) });
export const settingsSchema = z.object({ churchName: required('Church name', 150), logo: z.string().max(900_000).nullish() });

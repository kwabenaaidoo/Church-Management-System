import type { Role } from '@prisma/client';

const ADMINS: Role[] = ['SUPER_ADMIN', 'ADMIN'];
const OFFICERS: Role[] = [...ADMINS, 'ATTENDANCE_OFFICER'];
const READERS: Role[] = [...ADMINS, 'DEPARTMENT_LEADER', 'VIEWER'];
const EVERYONE: Role[] = [...OFFICERS, 'DEPARTMENT_LEADER', 'VIEWER'];

/** Single source of truth for RBAC. The frontend receives the resolved list. */
export const PERMISSIONS = {
  'members.read': READERS,
  'members.lookup': OFFICERS,
  'members.write': ADMINS,
  'qr.manage': ADMINS,
  'attendance.read': EVERYONE,
  'attendance.record': OFFICERS,
  'attendance.modify': ADMINS,
  'departments.read': EVERYONE,
  'departments.write': ADMINS,
  'services.read': EVERYONE,
  'services.write': ADMINS,
  'dashboard.read': READERS,
  'reports.read': READERS,
  'users.manage': ['SUPER_ADMIN'],
  'settings.manage': ['SUPER_ADMIN'],
  'audit.read': ['SUPER_ADMIN'],
} satisfies Record<string, Role[]>;

export type Permission = keyof typeof PERMISSIONS;
export const can = (role: Role, permission: Permission) => (PERMISSIONS[permission] as Role[]).includes(role);
export const permissionsFor = (role: Role) => (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  departmentId: number | null;
  mustChangePassword: boolean;
}

/** Department leaders are confined to their own department; others may filter freely. */
export const scopeDepartment = (user: AuthUser, requested?: number) =>
  user.role === 'DEPARTMENT_LEADER' ? (user.departmentId ?? -1) : requested;

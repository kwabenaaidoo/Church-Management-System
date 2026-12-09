import request from 'supertest';
import type { Role } from '@prisma/client';
import { app } from '../src/app.js';
import { prisma } from '../src/utils/prisma.js';
import { env } from '../src/utils/env.js';
import { hashPassword } from '../src/utils/crypto.js';
import { localDate } from '../src/utils/dates.js';

export { app, prisma, request };
export const PASSWORD = 'Correct-horse-42';

export async function resetDatabase() {
  if (!new URL(env.DATABASE_URL).pathname.includes('test')) throw new Error('Refusing to wipe a non-test database.');
  await prisma.attendance.deleteMany();
  await prisma.memberQrCode.deleteMany();
  await prisma.member.deleteMany();
  await prisma.service.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.user.deleteMany();
  await prisma.department.deleteMany();
  await prisma.counter.upsert({ where: { name: 'member_id' }, create: { name: 'member_id' }, update: { value: 0 } });
}

export async function login(role: Role, extra: { departmentId?: number; mustChangePassword?: boolean } = {}) {
  const email = `${role.toLowerCase()}-${Math.random().toString(36).slice(2, 8)}@test.org`;
  const user = await prisma.user.create({
    data: { name: role, email, role, passwordHash: await hashPassword(PASSWORD), mustChangePassword: false, ...extra },
  });
  const res = await request(app).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
  const auth = { Authorization: `Bearer ${res.body.data.accessToken}` };
  return {
    user,
    email,
    cookie: res.headers['set-cookie'] as unknown as string[],
    get: (url: string) => request(app).get(url).set(auth),
    post: (url: string, body?: object) => request(app).post(url).set(auth).send(body),
    put: (url: string, body?: object) => request(app).put(url).set(auth).send(body),
    del: (url: string, body?: object) => request(app).delete(url).set(auth).send(body),
  };
}
export type Client = Awaited<ReturnType<typeof login>>;

export const memberInput = (overrides: object = {}) => ({ firstName: 'John', lastName: 'Mensah', gender: 'MALE', ...overrides });

export const serviceInput = (overrides: object = {}) => ({
  name: 'Sunday Service', serviceDate: localDate(), startTime: '08:00', status: 'ACTIVE', ...overrides,
});

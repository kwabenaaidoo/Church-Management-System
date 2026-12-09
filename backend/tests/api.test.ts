import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app, login, memberInput, prisma, request, resetDatabase, serviceInput, PASSWORD, type Client } from './helpers.js';

let admin: Client, officer: Client, viewer: Client, leader: Client, root: Client;
let mediaId: number, choirId: number;

beforeAll(async () => {
  await resetDatabase();
  mediaId = (await prisma.department.create({ data: { name: 'Media' } })).id;
  choirId = (await prisma.department.create({ data: { name: 'Choir' } })).id;
  root = await login('SUPER_ADMIN');
  admin = await login('ADMIN');
  officer = await login('ATTENDANCE_OFFICER');
  viewer = await login('VIEWER');
  leader = await login('DEPARTMENT_LEADER', { departmentId: mediaId });
});
afterAll(() => prisma.$disconnect());

const newMember = async (overrides: object = {}) =>
  (await admin.post('/api/members', memberInput(overrides)).expect(201)).body.data;
const newQr = async (id: number) => (await admin.post(`/api/members/${id}/qr`).expect(201)).body.data.payload as string;
const newService = async (overrides: object = {}) =>
  (await admin.post('/api/services', serviceInput(overrides)).expect(201)).body.data;

describe('authentication', () => {
  it('rejects bad credentials with a generic message and logs the attempt', async () => {
    for (const email of [admin.email, 'nobody@test.org']) {
      const res = await request(app).post('/api/auth/login').send({ email, password: 'wrong-password-1' }).expect(401);
      expect(res.body).toMatchObject({ success: false, code: 'INVALID_CREDENTIALS' });
    }
    expect(await prisma.auditLog.count({ where: { action: 'LOGIN_FAILED' } })).toBeGreaterThanOrEqual(2);
  });

  it('locks an account after repeated failures', async () => {
    const u = await login('VIEWER');
    for (let i = 0; i < 5; i++) await request(app).post('/api/auth/login').send({ email: u.email, password: 'nope-nope-1' });
    await request(app).post('/api/auth/login').send({ email: u.email, password: PASSWORD }).expect(401);
  });

  it('protects endpoints without a token', async () => {
    await request(app).get('/api/members').expect(401);
    await request(app).get('/api/members').set('Authorization', 'Bearer junk').expect(401);
  });

  it('forces a password change before anything else', async () => {
    const u = await login('ADMIN', { mustChangePassword: true });
    expect((await u.get('/api/members').expect(403)).body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const res = await u.post('/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Brand-new-pass-9' }).expect(200);
    await u.get('/api/members').expect(401); // old access token is dead
    await request(app).get('/api/members').set('Authorization', `Bearer ${res.body.data.accessToken}`).expect(200);
  });

  it('rotates refresh tokens, requires the CSRF header, and logs out', async () => {
    const u = await login('VIEWER');
    await request(app).post('/api/auth/refresh').set('Cookie', u.cookie).expect(403);
    const header = { 'x-requested-with': 'church-app' };
    const next = await request(app).post('/api/auth/refresh').set(header).set('Cookie', u.cookie).expect(200);
    const cookie = next.headers['set-cookie'] as unknown as string[];
    expect(cookie[0]).toContain('HttpOnly');
    expect(cookie[0]).not.toBe(u.cookie[0]);
    await request(app).post('/api/auth/logout').set(header).set('Cookie', cookie).expect(200);
    await request(app).post('/api/auth/refresh').set(header).set('Cookie', cookie).expect(401);
  });

  it('cuts off a deactivated user immediately', async () => {
    const u = await login('ADMIN');
    await root.put(`/api/users/${u.user.id}`, { name: 'x', email: u.email, role: 'ADMIN', status: 'DISABLED' }).expect(200);
    await u.get('/api/members').expect(401);
  });
});

describe('authorization', () => {
  it('enforces role permissions on the server', async () => {
    await viewer.post('/api/members', memberInput()).expect(403);
    await officer.post('/api/members', memberInput()).expect(403);
    await officer.get('/api/members').expect(403);
    await officer.get('/api/dashboard/statistics').expect(403);
    await viewer.post('/api/attendance/manual', { memberId: 1, serviceId: 1 }).expect(403);
    await leader.post('/api/services', serviceInput()).expect(403);
    await admin.get('/api/users').expect(403);
    await admin.get('/api/audit-logs').expect(403);
    await root.get('/api/users').expect(200);
  });

  it('confines department leaders to their department and redacts for viewers', async () => {
    const mine = await newMember({ departmentId: mediaId, notes: 'private', dateOfBirth: '1990-01-01' });
    const other = await newMember({ departmentId: choirId, firstName: 'Ama' });
    const list = (await leader.get(`/api/members?departmentId=${choirId}`).expect(200)).body.data;
    expect(list.items.map((m: { id: number }) => m.id)).toEqual([mine.id]);
    await leader.get(`/api/members/${other.id}`).expect(404);
    await leader.get(`/api/attendance/member/${other.id}`).expect(404);
    const seen = (await viewer.get(`/api/members/${mine.id}`).expect(200)).body.data;
    expect(seen).not.toHaveProperty('notes');
    expect(seen).not.toHaveProperty('dateOfBirth');
    await viewer.get(`/api/members/${mine.id}/qr`).expect(403);
  });
});

describe('members', () => {
  it('assigns unique sequential IDs, even concurrently', async () => {
    const created = await Promise.all(Array.from({ length: 12 }, (_, i) => newMember({ firstName: `P${i}` })));
    const ids = created.map((m) => m.memberId);
    expect(new Set(ids).size).toBe(12);
    ids.forEach((value) => expect(value).toMatch(/^CH-\d{6}$/));
  });

  it('refuses duplicate member IDs at the database and client-chosen IDs at the API', async () => {
    const m = await newMember();
    await expect(
      prisma.member.create({
        data: { memberId: m.memberId, firstName: 'a', lastName: 'b', gender: 'MALE', registrationDate: new Date() },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    await admin.post('/api/members', memberInput({ memberId: 'CH-999999' })).expect(400);
  });

  it('validates input and updates a member', async () => {
    const bad = await admin.post('/api/members', { firstName: '', gender: 'X', dateOfBirth: '2999-01-01' }).expect(400);
    expect(bad.body.errors.map((e: { field: string }) => e.field)).toEqual(
      expect.arrayContaining(['firstName', 'lastName', 'gender', 'dateOfBirth']),
    );
    const m = await newMember();
    const updated = await admin.put(`/api/members/${m.id}`, memberInput({ occupation: 'Teacher', departmentId: mediaId })).expect(200);
    expect(updated.body.data).toMatchObject({ occupation: 'Teacher', memberId: m.memberId });
  });

  it('searches, filters and paginates on the server', async () => {
    await newMember({ firstName: 'Zebedee', lastName: 'Quaye', phone: '0244000111', departmentId: choirId });
    for (const q of ['Zebedee Quaye', '0244000111', 'zeb choir']) {
      const res = await admin.get(`/api/members?q=${encodeURIComponent(q)}`).expect(200);
      expect(res.body.data.total).toBe(1);
    }
    const page = (await admin.get('/api/members?pageSize=2&sort=name&order=asc').expect(200)).body.data;
    expect(page.items).toHaveLength(2);
    await admin.get('/api/members?pageSize=5000').expect(400);
  });
});

describe('QR codes', () => {
  it('generates one random active code per member and stores no plain token', async () => {
    const m = await newMember({ phone: '0201234567' });
    const payload = await newQr(m.id);
    expect(payload).toMatch(/^CHURCH_ATTENDANCE:[A-Za-z0-9_-]{43}$/);
    expect((await admin.post(`/api/members/${m.id}/qr`).expect(409)).body.code).toBe('QR_EXISTS');
    expect((await admin.get(`/api/members/${m.id}/qr`).expect(200)).body.data.payload).toBe(payload);
    const row = await prisma.memberQrCode.findFirstOrThrow({ where: { memberId: m.id } });
    expect(JSON.stringify(row)).not.toContain(payload.split(':')[1]);
    await expect(
      prisma.memberQrCode.create({ data: { memberId: m.id, activeMemberId: m.id, tokenHash: 'f'.repeat(64) } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects invalid, revoked and regenerated codes', async () => {
    const service = await newService();
    const scan = (payload: string) => officer.post('/api/attendance/scan', { payload, serviceId: service.id });
    for (const junk of ['hello', 'CHURCH_ATTENDANCE:abc', `CHURCH_ATTENDANCE:${'a'.repeat(43)}`]) {
      expect((await scan(junk).expect(400)).body.code).toBe('INVALID_QR');
    }
    const m = await newMember();
    const first = await newQr(m.id);
    const second = (await admin.post(`/api/members/${m.id}/qr/regenerate`).expect(201)).body.data.payload;
    expect((await scan(first).expect(410)).body.code).toBe('QR_REVOKED');
    await scan(second).expect(201);
    await admin.post(`/api/members/${m.id}/qr/revoke`).expect(200);
    expect((await scan(second).expect(410)).body.code).toBe('QR_REVOKED');
  });
});

describe('attendance', () => {
  it('records once per service, across multiple services, and updates the dashboard', async () => {
    const m = await newMember({ departmentId: mediaId });
    const payload = await newQr(m.id);
    const [a, b] = [await newService({ name: 'A' }), await newService({ name: 'B' })];
    const before = (await admin.get('/api/dashboard/statistics').expect(200)).body.data.todayAttendance;

    const ok = await officer.post('/api/attendance/scan', { payload, serviceId: a.id }).expect(201);
    expect(ok.body.data.member).toMatchObject({ memberId: m.memberId, department: 'Media' });
    const dup = await officer.post('/api/attendance/scan', { payload, serviceId: a.id }).expect(409);
    expect(dup.body.code).toBe('ALREADY_RECORDED');
    expect(dup.body.message).toMatch(/already marked present at/);
    await officer.post('/api/attendance/scan', { payload, serviceId: b.id }).expect(201);

    const after = (await admin.get('/api/dashboard/statistics').expect(200)).body.data.todayAttendance;
    expect(after).toBe(before + 2);
    const history = (await admin.get(`/api/attendance/member/${m.id}`).expect(200)).body.data;
    expect(history.total).toBe(2);
    const stored = history.items[0];
    expect(Math.abs(new Date(stored.checkInTime).getTime() - Date.now())).toBeLessThan(60_000);
  });

  it('counts simultaneous scans only once', async () => {
    const m = await newMember();
    const payload = await newQr(m.id);
    const s = await newService();
    const results = await Promise.all(Array.from({ length: 8 }, () => officer.post('/api/attendance/scan', { payload, serviceId: s.id })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(7);
    expect(await prisma.attendance.count({ where: { memberId: m.id } })).toBe(1);
  });

  it('blocks inactive members and non-active services', async () => {
    const m = await newMember();
    const payload = await newQr(m.id);
    const scheduled = await newService({ status: 'SCHEDULED' });
    expect((await officer.post('/api/attendance/scan', { payload, serviceId: scheduled.id }).expect(409)).body.code).toBe('NO_ACTIVE_SERVICE');
    await officer.post('/api/attendance/scan', { payload, serviceId: scheduled.id, override: true }).expect(409);
    await admin.post(`/api/members/${m.id}/deactivate`).expect(200);
    const live = await newService();
    expect((await officer.post('/api/attendance/scan', { payload, serviceId: live.id }).expect(403)).body.code).toBe('MEMBER_INACTIVE');
    await officer.post('/api/attendance/manual', { memberId: m.id, serviceId: live.id }).expect(403);
  });

  it('supports manual entry, admin override, correction and deletion with an audit trail', async () => {
    const m = await newMember();
    const live = await newService();
    const later = await newService({ status: 'SCHEDULED', name: 'Later' });
    await officer.post('/api/attendance/manual', { memberId: m.id, serviceId: live.id }).expect(201);
    await officer.post('/api/attendance/manual', { memberId: m.id, serviceId: live.id }).expect(409);
    await officer.post('/api/attendance/manual', { memberId: m.id, serviceId: later.id }).expect(409);
    await admin.post('/api/attendance/manual', { memberId: m.id, serviceId: later.id }).expect(201);
    const rows = await prisma.attendance.findMany({ where: { memberId: m.id }, orderBy: { id: 'asc' } });
    expect(rows.map((r) => r.method)).toEqual(['MANUAL', 'ADMIN']);
    expect(rows[0].scannerUserId).toBe(officer.user.id);

    await officer.put(`/api/attendance/${rows[0].id}`, { checkInTime: new Date().toISOString(), reason: 'x' }).expect(403);
    await admin.put(`/api/attendance/${rows[0].id}`, { serviceId: later.id, reason: 'wrong service' }).expect(409);
    await admin.put(`/api/attendance/${rows[0].id}`, { checkInTime: new Date().toISOString(), reason: 'clock' }).expect(200);
    await admin.del(`/api/attendance/${rows[1].id}`, {}).expect(400);
    await admin.del(`/api/attendance/${rows[1].id}`, { reason: 'entered by mistake' }).expect(200);
    const actions = (await prisma.auditLog.findMany({ where: { entity: 'attendance' } })).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['ATTENDANCE_MANUAL', 'ATTENDANCE_MODIFIED', 'ATTENDANCE_DELETED']));
  });

  it('re-validates offline scans when they sync', async () => {
    const m = await newMember();
    const payload = await newQr(m.id);
    const s = await newService();
    const at = new Date().toISOString();
    const item = (clientId: string, extra: object = {}) => ({ clientId, payload, serviceId: s.id, scannedAt: at, ...extra });
    const res = await officer.post('/api/attendance/sync', {
      scans: [
        item('early', { scannedAt: new Date(Date.now() - 3_600_000).toISOString() }),
        item('future', { scannedAt: new Date(Date.now() + 3_600_000).toISOString() }),
        item('forged', { payload: `CHURCH_ATTENDANCE:${'z'.repeat(43)}` }),
        item('good'),
        item('again'),
      ],
    }).expect(200);
    expect(res.body.data.map((r: { status: string }) => r.status)).toEqual(['rejected', 'rejected', 'rejected', 'recorded', 'duplicate']);
    expect(await prisma.attendance.count({ where: { memberId: m.id, syncedOffline: true } })).toBe(1);
  });
});

describe('services, departments and reports', () => {
  it('protects history from deletion', async () => {
    const used = (await prisma.attendance.findFirstOrThrow()).serviceId;
    expect((await admin.del(`/api/services/${used}`).expect(409)).body.code).toBe('HAS_ATTENDANCE');
    expect((await admin.del(`/api/departments/${mediaId}`).expect(409)).body.code).toBe('IN_USE');
    await admin.post('/api/departments', { name: 'Media' }).expect(409);
  });

  it('archives a member, revoking the code but keeping history', async () => {
    const m = await newMember();
    const payload = await newQr(m.id);
    const s = await newService();
    await officer.post('/api/attendance/scan', { payload, serviceId: s.id }).expect(201);
    await admin.del(`/api/members/${m.id}`).expect(200);
    const again = await newService();
    await officer.post('/api/attendance/scan', { payload, serviceId: again.id }).expect(410);
    expect(await prisma.attendance.count({ where: { memberId: m.id } })).toBe(1);
  });

  it('returns dashboard charts and exports every report in every format', async () => {
    const charts = (await admin.get('/api/dashboard/attendance').expect(200)).body.data;
    expect(charts.last7).toHaveLength(7);
    expect(charts.monthly).toHaveLength(12);
    expect(charts.growth.at(-1).total).toBeGreaterThan(0);
    await leader.get('/api/dashboard/attendance').expect(200);
    for (const type of ['attendance', 'members', 'departments']) {
      for (const format of ['json', 'csv', 'xlsx', 'pdf']) {
        await admin.get(`/api/reports/${type}?format=${format}`).expect(200);
      }
    }
    const pdf = await admin.get('/api/reports/attendance?format=pdf').buffer(true);
    expect(pdf.headers['content-type']).toContain('application/pdf');
  });

  it('neutralises spreadsheet formulas and hides internals in errors', async () => {
    await newMember({ firstName: '=HYPERLINK("x")' });
    const csv = (await admin.get('/api/reports/members?format=csv').expect(200)).text;
    expect(csv).toContain(`"'=HYPERLINK`);
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{bad').expect(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at |stack/);
  });
});

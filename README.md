# Church Management System

Member database with a unique QR attendance card per member.
React + TypeScript + Vite + Tailwind (frontend) · Express + TypeScript + Prisma (backend) · MySQL 8.

## What it does
Register members → generate a QR card (print/download) → create and activate a service → scan at the door → duplicate-proof attendance → dashboard, history, reports (CSV/Excel/PDF), audit log, roles.

## Local development
Requirements: Node 20+, MySQL 8 (or MariaDB 10.6+).

```bash
# 1. database
mysql -u root -p -e "CREATE DATABASE church_db CHARACTER SET utf8mb4;"

# 2. backend
cd backend
cp ../.env.example .env        # edit DATABASE_URL, JWT_SECRET, QR_ENCRYPTION_KEY
npm install
npx prisma generate
npx prisma migrate deploy      # applies prisma/migrations
npm run seed                   # departments + first Super Admin (password printed once)
npm run dev                    # http://localhost:5000

# 3. frontend (new terminal)
cd frontend
npm install
npm run dev                    # http://localhost:5173  (proxies /api to :5000)
```
Sign in with the seeded Super Admin; you must change the temporary password immediately.
Camera scanning needs HTTPS or `localhost`. To test on a phone, use a tunnel (e.g. `cloudflared`) or deploy.

## Tests
```bash
mysql -e "CREATE DATABASE church_test;" && mysql church_test < backend/prisma/migrations/*/migration.sql
cd backend && TEST_DATABASE_URL="mysql://USER:PASS@127.0.0.1:3306/church_test" npm test   # 23 API tests
cd frontend && npm test                                                                  # offline-queue tests
```
The backend tests **wipe the database they connect to** (they refuse names without "test").
They cover login/lockout/refresh rotation, role permissions, department scoping, unique member IDs
(including 12 concurrent registrations), QR generate/regenerate/revoke, 8 simultaneous scans counting once,
inactive members, non-active services, manual/admin attendance, offline sync validation, archiving, reports, CSV formula safety.

## Production deployment
**Database**: any managed MySQL 8 (PlanetScale-style Vitess is not supported: it needs real foreign keys). Set `DB_SSL=true`.

**Backend (Render/Railway/VPS)**
- Build: `npm install && npm run build` · Start: `npx prisma migrate deploy && node dist/server.js`
- First deploy only: run `npm run seed` once (set `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`, or read the printed temporary password).
- Env: `DATABASE_URL`, `JWT_SECRET`, `QR_ENCRYPTION_KEY` (both ≥32 random chars), `FRONTEND_URL` (your frontend origin), `NODE_ENV=production`, `TRUST_PROXY=1`, `SMTP_URL` for reset emails.
- The app refuses to start in production with placeholder secrets.

**Frontend (Vercel)**
- Root `frontend/`, build `npm run build`, output `dist`.
- Edit `vercel.json` and put your backend URL in the `/api` rewrite. This keeps the API same-origin, so the httpOnly refresh cookie works with `COOKIE_SAMESITE=lax`.
- Alternative: set `VITE_API_URL` to the API origin and `COOKIE_SAMESITE=none` (cookies then need HTTPS and `FRONTEND_URL` must match exactly).

**Back up `QR_ENCRYPTION_KEY`.** Losing it means printed cards can't be re-displayed (members must be re-issued); scanning existing cards still works.

## Design notes
- **QR content**: `CHURCH_ATTENDANCE:<256-bit random token>`. Nothing personal. The server stores only the SHA-256 (lookup) and an AES-GCM copy so a card can be reprinted. Regenerate/disable revokes the old code immediately.
- **Database-enforced rules**: `UNIQUE(member_id, service_id)` on attendance; `UNIQUE(active_member_id)` on QR codes gives exactly one active code per member; unique `member_id`; member IDs come from a locked counter row.
- **Roles** (checked on every API call, see `backend/src/utils/permissions.ts`): Super Admin (everything, users, audit, settings) · Admin (members, departments, services, attendance) · Attendance Officer (scanner, manual check-in, attendance list) · Department Leader (own department only) · Viewer (read-only, personal fields redacted).
- **Sessions**: 15-minute access token in memory + rotating httpOnly refresh cookie; reuse of an old refresh token revokes all sessions; lockout after 5 failures; deactivating a user cuts access immediately.
- **Offline scanning**: with no connection the scanner stores only the raw scan (code, service, time) on the device. Nothing counts until the server validates it on reconnect: token, active member, and that the scan time falls inside the window the service was active. Replays are harmless (unique constraint). The UI says "not yet verified". Queued scans are per-user and survive reloads.
- **Services**: scanner records only against ACTIVE services; admins can explicitly pick another (recorded as method ADMIN). Services with attendance can't be deleted, only cancelled.
- **Archiving** a member is a soft delete: hidden, QR revoked, history kept, restorable.
- Photos and the church logo are stored in MySQL so they survive redeploys on ephemeral hosts.

## Known limits
- Multi-department membership is modelled (`member_departments`) but the UI uses one primary department.
- Excel/CSV/PDF exports are capped (50,000 / 5,000 rows); narrow the range for more.
- Password-reset emails need `SMTP_URL`; without it the link is logged in development only.
- No Docker or CI files are included.

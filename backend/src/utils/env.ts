import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  DATABASE_URL: z.string().startsWith('mysql://', 'DATABASE_URL must start with mysql://'),
  DB_SSL: z.enum(['true', 'false']).default('false'),
  DB_SSL_CA: z.string().optional(),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  QR_ENCRYPTION_KEY: z.string().min(32, 'QR_ENCRYPTION_KEY must be at least 32 characters'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().positive().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().positive().default(7),
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  APP_TIMEZONE: z.string().default('Africa/Accra'),
  MEMBER_ID_PREFIX: z.string().regex(/^[A-Z]{1,6}$/).default('CH'),
  OFFLINE_MAX_AGE_HOURS: z.coerce.number().positive().default(24),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('Church Admin <no-reply@example.org>'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}
if (parsed.data.NODE_ENV === 'production' && /CHANGE_THIS/i.test(parsed.data.JWT_SECRET + parsed.data.QR_ENCRYPTION_KEY)) {
  console.error('Refusing to start: replace the placeholder secrets before running in production.');
  process.exit(1);
}

export const env = parsed.data;
export const allowedOrigins = env.FRONTEND_URL.split(',').map((s) => s.trim().replace(/\/$/, ''));

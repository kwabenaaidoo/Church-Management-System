import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { env } from './env.js';

function poolConfig() {
  const url = new URL(env.DATABASE_URL);
  const ssl = env.DB_SSL === 'true' || url.searchParams.has('sslaccept') || url.searchParams.get('ssl-mode') === 'REQUIRED';
  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: env.DB_POOL_SIZE,
    ssl: ssl ? (env.DB_SSL_CA ? { ca: env.DB_SSL_CA.replace(/\\n/g, '\n') } : true) : undefined,
    // Needed for MySQL 8 password auth on non-TLS (local) connections only.
    allowPublicKeyRetrieval: !ssl,
    initSql: "SET time_zone = '+00:00'",
  };
}

export const prisma = new PrismaClient({ adapter: new PrismaMariaDb(poolConfig()) });
export type Tx = Prisma.TransactionClient;

export const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

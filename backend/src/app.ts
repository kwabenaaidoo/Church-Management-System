import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env, allowedOrigins } from './utils/env.js';
import { logger } from './utils/logger.js';
import { prisma } from './utils/prisma.js';
import { api } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', env.TRUST_PROXY);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: allowedOrigins, credentials: true, exposedHeaders: ['Content-Disposition'] }));
app.use(
  pinoHttp({
    logger,
    // Never log headers or bodies: they carry tokens and personal data.
    serializers: {
      req: (req) => ({ method: req.method, url: String(req.url).split('?')[0] }),
      res: (res) => ({ statusCode: res.statusCode }),
    },
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.get('/health', async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ success: true });
});
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});
app.use('/api', api);
app.use(notFoundHandler);
app.use(errorHandler);

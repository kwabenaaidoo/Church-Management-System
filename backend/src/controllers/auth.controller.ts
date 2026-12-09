import type { CookieOptions, Request, Response } from 'express';
import { env, allowedOrigins } from '../utils/env.js';
import { forbidden } from '../utils/errors.js';
import * as auth from '../services/auth.service.js';
import * as v from '../validators/index.js';

const COOKIE = 'cms_refresh';
const cookieOptions = (): CookieOptions => ({
  httpOnly: true,
  secure: env.NODE_ENV === 'production' || env.COOKIE_SAMESITE === 'none',
  sameSite: env.COOKIE_SAMESITE,
  path: '/api/auth',
});

/** CSRF defence for the cookie-based endpoints: a custom header forces a CORS preflight. */
function assertSameApp(req: Request) {
  const origin = req.get('origin');
  const sameHost = origin && new URL(origin).host === req.get('host');
  if (req.get('x-requested-with') !== 'church-app' || (origin && !sameHost && !allowedOrigins.includes(origin))) {
    throw forbidden('Request origin not allowed.');
  }
}

function sendSession(res: Response, session: Awaited<ReturnType<typeof auth.login>>) {
  res.cookie(COOKIE, session.refreshToken, { ...cookieOptions(), maxAge: env.REFRESH_TOKEN_DAYS * 864e5 });
  res.json({ success: true, data: { accessToken: session.accessToken, user: session.user } });
}

export async function login(req: Request, res: Response) {
  const { email, password } = v.loginSchema.parse(req.body);
  sendSession(res, await auth.login(req, email, password));
}

export async function refresh(req: Request, res: Response) {
  assertSameApp(req);
  sendSession(res, await auth.refresh(req.cookies?.[COOKIE]));
}

export async function logout(req: Request, res: Response) {
  assertSameApp(req);
  await auth.logout(req.cookies?.[COOKIE]);
  res.clearCookie(COOKIE, cookieOptions()).json({ success: true });
}

export async function forgotPassword(req: Request, res: Response) {
  await auth.forgotPassword(req, v.forgotSchema.parse(req.body).email);
  res.json({ success: true, message: 'If that account exists, a reset link has been sent.' });
}

export async function resetPassword(req: Request, res: Response) {
  const { token, password } = v.resetSchema.parse(req.body);
  await auth.resetPassword(req, token, password);
  res.json({ success: true, message: 'Password updated. You can now sign in.' });
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = v.changePasswordSchema.parse(req.body);
  sendSession(res, await auth.changePassword(req, currentPassword, newPassword));
}

export const me = (req: Request, res: Response) => {
  res.json({ success: true, data: auth.publicUser(req.user!) });
};

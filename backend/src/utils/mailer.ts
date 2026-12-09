import nodemailer from 'nodemailer';
import { env } from './env.js';
import { logger } from './logger.js';

export async function sendPasswordReset(to: string, link: string) {
  if (env.SMTP_URL) {
    await nodemailer.createTransport(env.SMTP_URL).sendMail({
      from: env.MAIL_FROM,
      to,
      subject: 'Reset your password',
      text: `Use this link within 30 minutes to choose a new password:\n\n${link}\n\nIf you did not ask for this, ignore this email.`,
    });
  } else if (env.NODE_ENV === 'development') {
    logger.info(`SMTP_URL not set. Password reset link for ${to}: ${link}`);
  } else {
    logger.warn('Password reset requested but SMTP_URL is not configured; no email was sent.');
  }
}

import type { Request } from 'express';
import { prisma, isUniqueViolation, type Tx } from '../utils/prisma.js';
import { QR_PREFIX, decrypt, encrypt, randomToken, sha256 } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { audit } from '../utils/audit.js';
import { findVisibleMember } from './member.service.js';

async function assertEligible(req: Request, memberId: number) {
  const member = await findVisibleMember(memberId, req.user!);
  if (member.deletedAt || member.membershipStatus !== 'ACTIVE') {
    throw new AppError(409, 'Only active members can be issued a QR code.', 'MEMBER_INACTIVE');
  }
  return member;
}

async function insertCode(tx: Tx, memberId: number) {
  const token = randomToken(32); // 256 bits from the OS CSPRNG
  const row = await tx.memberQrCode.create({
    data: { memberId, activeMemberId: memberId, tokenHash: sha256(token), tokenEncrypted: encrypt(token) },
  });
  return { status: 'ACTIVE' as const, payload: QR_PREFIX + token, generatedAt: row.generatedAt };
}

const revokeActive = (tx: Tx, memberId: number) =>
  tx.memberQrCode.updateMany({
    where: { memberId, status: 'ACTIVE' },
    data: { status: 'REVOKED', revokedAt: new Date(), activeMemberId: null, tokenEncrypted: null },
  });

export async function getQr(req: Request, memberId: number) {
  await findVisibleMember(memberId, req.user!);
  const row = await prisma.memberQrCode.findFirst({ where: { memberId }, orderBy: { id: 'desc' } });
  if (!row) return { status: 'NONE' as const, payload: null, generatedAt: null };
  if (row.status === 'REVOKED') return { status: 'REVOKED' as const, payload: null, generatedAt: row.generatedAt };
  try {
    return { status: 'ACTIVE' as const, payload: QR_PREFIX + decrypt(row.tokenEncrypted!), generatedAt: row.generatedAt };
  } catch {
    throw new AppError(409, 'This card cannot be re-printed (the encryption key changed). Regenerate the QR code.', 'QR_UNREADABLE');
  }
}

export async function generateQr(req: Request, memberId: number) {
  const member = await assertEligible(req, memberId);
  try {
    const result = await prisma.$transaction((tx) => insertCode(tx, memberId));
    await audit(req, 'QR_GENERATED', 'member', memberId, `QR code generated for ${member.memberId}`);
    return result;
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError(409, 'This member already has an active QR code.', 'QR_EXISTS');
    throw e;
  }
}

export async function regenerateQr(req: Request, memberId: number) {
  const member = await assertEligible(req, memberId);
  const result = await prisma.$transaction(async (tx) => {
    await revokeActive(tx, memberId);
    return insertCode(tx, memberId);
  });
  await audit(req, 'QR_REGENERATED', 'member', memberId, `QR code regenerated for ${member.memberId}; previous code invalidated`);
  return result;
}

export async function revokeQr(req: Request, memberId: number) {
  const member = await findVisibleMember(memberId, req.user!);
  const { count } = await revokeActive(prisma, memberId);
  if (!count) throw new AppError(409, 'This member has no active QR code.', 'QR_NOT_ACTIVE');
  await audit(req, 'QR_REVOKED', 'member', memberId, `QR code disabled for ${member.memberId}`);
}

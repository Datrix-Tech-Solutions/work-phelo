import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMQPublisher } from '../messaging/rabbitmq.publisher';
import {
  StartApprovalChallengeDto,
  VerifyApprovalChallengeDto,
} from './dto/approval-challenge.dto';

export const APPROVAL_CODE_TTL_MS = 5 * 60 * 1000;
export const APPROVAL_CODE_MAX_ATTEMPTS = 5;
/** Codes one person may be sent per window, so guesses stay limited. */
export const APPROVAL_CODE_MAX_CHALLENGES = 20;
export const APPROVAL_CODE_CHALLENGE_WINDOW_MS = 15 * 60 * 1000;

const RETENTION_MS = 24 * 60 * 60 * 1000;

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

// The code is hashed with the ticket, which is never stored, so the database
// alone is not enough to work a six-digit code out.
const hashCode = (token: string, code: string) => sha256(`${token}:${code}`);

function maskEmail(email: string) {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 2)}***@${domain}`;
}

// Refusals are returned rather than thrown: the calling service words them for
// its own user, and a 401 passed through would look like an expired session.
export type StartResult =
  | { ok: true; challengeToken: string; maskedEmail: string }
  | { ok: false; reason: 'LIMIT' };

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: 'EXPIRED' }
  | { ok: false; reason: 'WRONG_CODE'; attemptsLeft: number };

/** Email one-time codes confirming an action by someone already signed in. */
@Injectable()
export class ApprovalCodeService {
  private readonly logger = new Logger(ApprovalCodeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitmq: RabbitMQPublisher,
  ) {}

  async start(
    tenantId: string,
    dto: StartApprovalChallengeDto,
  ): Promise<StartResult> {
    const { userId, action, subjectId, subjectVersion, subject } = dto;
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId, status: 'ACTIVE' },
      include: { tenant: true },
    });
    if (!user) throw new NotFoundException('User not found');

    const token = randomBytes(32).toString('hex');
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const now = Date.now();

    const allowed = await this.prisma.$transaction(async (tx) => {
      // Locks the user's row, so parallel requests cannot slip past the limit.
      await tx.user.update({
        where: { id: userId },
        data: { updatedAt: new Date(now) },
      });
      const recent = await tx.actionChallenge.count({
        where: {
          userId,
          createdAt: { gt: new Date(now - APPROVAL_CODE_CHALLENGE_WINDOW_MS) },
        },
      });
      if (recent >= APPROVAL_CODE_MAX_CHALLENGES) return false;
      // Only the newest code for this record stays usable.
      await tx.actionChallenge.updateMany({
        where: { userId, action, subjectId, usedAt: null },
        data: { usedAt: new Date(now) },
      });
      await tx.actionChallenge.deleteMany({
        where: { userId, createdAt: { lt: new Date(now - RETENTION_MS) } },
      });
      await tx.actionChallenge.create({
        data: {
          userId,
          action,
          subjectId,
          subjectVersion,
          tokenHash: sha256(token),
          codeHash: hashCode(token, code),
          expiresAt: new Date(now + APPROVAL_CODE_TTL_MS),
        },
      });
      return true;
    });
    if (!allowed) return { ok: false, reason: 'LIMIT' };

    try {
      await this.rabbitmq.notificationApprovalOtp({
        userId,
        tenantId,
        email: user.email,
        firstName: user.firstName,
        otp: code,
        tenantName: user.tenant.name,
        subject,
      });
    } catch (error) {
      this.logger.error(`Failed to send approval code for ${userId}`, error);
      throw new ServiceUnavailableException(
        'We could not send your code. Please try again.',
      );
    }

    return {
      ok: true,
      challengeToken: token,
      maskedEmail: maskEmail(user.email),
    };
  }

  /** Uses the code up, if it is right and was sent for exactly this action. */
  async verify(
    tenantId: string,
    dto: VerifyApprovalChallengeDto,
  ): Promise<VerifyResult> {
    const expired = { ok: false, reason: 'EXPIRED' } as const;
    const challenge = await this.prisma.actionChallenge.findFirst({
      where: {
        tokenHash: sha256(dto.challengeToken),
        userId: dto.userId,
        action: dto.action,
        subjectId: dto.subjectId,
        subjectVersion: dto.subjectVersion,
        usedAt: null,
        expiresAt: { gt: new Date() },
        user: { tenantId },
      },
    });
    if (!challenge) return expired;

    // The attempt is taken before the code is compared, so parallel requests
    // cannot get more than the allowed number of guesses.
    const taken = await this.prisma.actionChallenge.updateMany({
      where: {
        id: challenge.id,
        usedAt: null,
        attempts: { lt: APPROVAL_CODE_MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    if (taken.count !== 1) return expired;

    const current = await this.prisma.actionChallenge.findUniqueOrThrow({
      where: { id: challenge.id },
    });
    const matches = timingSafeEqual(
      Buffer.from(current.codeHash),
      Buffer.from(hashCode(dto.challengeToken, dto.code)),
    );
    if (!matches) {
      const attemptsLeft = APPROVAL_CODE_MAX_ATTEMPTS - current.attempts;
      return attemptsLeft > 0
        ? { ok: false, reason: 'WRONG_CODE', attemptsLeft }
        : expired;
    }

    const used = await this.prisma.actionChallenge.updateMany({
      where: { id: challenge.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    return used.count === 1 ? { ok: true } : expired;
  }
}

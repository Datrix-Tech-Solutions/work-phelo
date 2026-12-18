import {
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMQPublisher } from '../messaging/rabbitmq.publisher';

export const LOGIN_CODE_TTL_MS = 5 * 60 * 1000;
export const LOGIN_CODE_RESEND_WAIT_MS = 60 * 1000;
export const LOGIN_CODE_MAX_ATTEMPTS = 5;
export const LOGIN_CODE_MAX_RESENDS = 3;
/** New sign-ins one account may start per window, so guesses stay limited. */
export const LOGIN_CODE_MAX_CHALLENGES = 5;
export const LOGIN_CODE_CHALLENGE_WINDOW_MS = 15 * 60 * 1000;

const EXPIRED_MESSAGE = 'This sign-in has expired. Please sign in again.';
const CHALLENGE_RETENTION_MS = 24 * 60 * 60 * 1000;

interface CodeRecipient {
  id: string;
  tenantId: string;
  email: string;
  firstName: string;
  sessionVersion?: number;
}

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

// The code is hashed with the ticket, which is never stored, so the database
// alone is not enough to work a six-digit code out.
const hashCode = (token: string, code: string) => sha256(`${token}:${code}`);

const newCode = () => randomInt(0, 1_000_000).toString().padStart(6, '0');

function maskEmail(email: string) {
  const [name, domain] = email.split('@');
  return `${name.slice(0, 2)}***@${domain}`;
}

/** Email one-time codes: the second step of signing in. */
@Injectable()
export class LoginCodeService {
  private readonly logger = new Logger(LoginCodeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitmq: RabbitMQPublisher,
  ) {}

  /** True when the company has Security switched on with Email OTP. */
  isRequired(tenant: {
    moduleConfig?: unknown;
    featureConfig?: unknown;
  }): boolean {
    const modules = tenant.moduleConfig as Record<string, boolean> | null;
    const features = tenant.featureConfig as Record<
      string,
      Record<string, boolean>
    > | null;
    return modules?.security === true && features?.security?.emailOtp === true;
  }

  async start(user: CodeRecipient, tenantName: string) {
    const token = randomBytes(32).toString('hex');
    const code = newCode();
    const now = Date.now();

    await this.prisma.$transaction(async (tx) => {
      // Locks the user's row, so parallel sign-ins cannot slip past the limit.
      await tx.user.update({
        where: { id: user.id },
        data: { updatedAt: new Date(now) },
      });
      const recent = await tx.loginChallenge.count({
        where: {
          userId: user.id,
          createdAt: { gt: new Date(now - LOGIN_CODE_CHALLENGE_WINDOW_MS) },
        },
      });
      if (recent >= LOGIN_CODE_MAX_CHALLENGES) {
        throw new HttpException(
          'Too many sign-in codes requested. Please try again in 15 minutes.',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      // Only the newest sign-in stays open.
      await tx.loginChallenge.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date(now) },
      });
      await tx.loginChallenge.deleteMany({
        where: {
          userId: user.id,
          createdAt: { lt: new Date(now - CHALLENGE_RETENTION_MS) },
        },
      });
      await tx.loginChallenge.create({
        data: {
          userId: user.id,
          tokenHash: sha256(token),
          codeHash: hashCode(token, code),
          sessionVersion: user.sessionVersion ?? 0,
          expiresAt: new Date(now + LOGIN_CODE_TTL_MS),
          lastSentAt: new Date(now),
        },
      });
    });

    await this.send(user, tenantName, code);

    return {
      requiresMfa: true as const,
      mfaMethod: 'EMAIL_OTP' as const,
      challengeToken: token,
      maskedEmail: maskEmail(user.email),
    };
  }

  async resend(token: string) {
    const challenge = await this.findOpen(token);
    if (challenge.resendCount >= LOGIN_CODE_MAX_RESENDS) {
      throw new HttpException(
        'No more codes can be sent. Please sign in again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = newCode();
    const now = Date.now();
    // Wrong attempts carry over: a new code does not buy new guesses.
    const { count } = await this.prisma.loginChallenge.updateMany({
      where: {
        id: challenge.id,
        usedAt: null,
        resendCount: { lt: LOGIN_CODE_MAX_RESENDS },
        lastSentAt: { lte: new Date(now - LOGIN_CODE_RESEND_WAIT_MS) },
      },
      data: {
        codeHash: hashCode(token, code),
        expiresAt: new Date(now + LOGIN_CODE_TTL_MS),
        lastSentAt: new Date(now),
        resendCount: { increment: 1 },
      },
    });
    if (count !== 1) {
      throw new HttpException(
        'Please wait a minute before asking for another code.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    await this.send(challenge.user, challenge.user.tenant.name, code);
    return { message: 'A new code has been sent.' };
  }

  /** Uses up the challenge and returns who it was for. */
  async verify(token: string, code: string) {
    const challenge = await this.findOpen(token);

    // The attempt is taken before the code is compared, so parallel requests
    // cannot get more than the allowed number of guesses.
    const taken = await this.prisma.loginChallenge.updateMany({
      where: {
        id: challenge.id,
        usedAt: null,
        attempts: { lt: LOGIN_CODE_MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    if (taken.count !== 1) throw new GoneException(EXPIRED_MESSAGE);

    const current = await this.prisma.loginChallenge.findUniqueOrThrow({
      where: { id: challenge.id },
    });
    const matches = timingSafeEqual(
      Buffer.from(current.codeHash),
      Buffer.from(hashCode(token, code)),
    );
    if (!matches) {
      const left = LOGIN_CODE_MAX_ATTEMPTS - current.attempts;
      if (left <= 0) {
        throw new GoneException(
          'Too many incorrect codes. Please sign in again.',
        );
      }
      throw new UnauthorizedException(
        `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} remaining.`,
      );
    }

    const used = await this.prisma.loginChallenge.updateMany({
      where: { id: challenge.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (used.count !== 1) throw new GoneException(EXPIRED_MESSAGE);

    return {
      userId: challenge.userId,
      sessionVersion: challenge.sessionVersion,
    };
  }

  private async findOpen(token: string) {
    const challenge = await this.prisma.loginChallenge.findUnique({
      where: { tokenHash: sha256(token) },
      include: { user: { include: { tenant: true } } },
    });
    if (!challenge || challenge.usedAt || challenge.expiresAt <= new Date()) {
      throw new GoneException(EXPIRED_MESSAGE);
    }
    return challenge;
  }

  private async send(user: CodeRecipient, tenantName: string, code: string) {
    try {
      await this.rabbitmq.notificationLoginOtp({
        userId: user.id,
        tenantId: user.tenantId,
        email: user.email,
        firstName: user.firstName,
        otp: code,
        tenantName,
      });
    } catch (error) {
      this.logger.error(`Failed to send sign-in code for ${user.id}`, error);
      throw new ServiceUnavailableException(
        'We could not send your code. Please try again.',
      );
    }
  }
}

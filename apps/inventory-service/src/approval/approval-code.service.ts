import {
  GoneException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ApprovalCodeClient, ApprovalSubject } from './approval-code.client';

/** The record a code is asked for, or spent on. */
export interface ApprovalRecord {
  action: 'PURCHASE_ORDER' | 'TRANSFER' | 'STOCK_MOVEMENT' | 'APPROVAL_SETTING';
  id: string;
  /** When it last changed, so editing it voids a code already sent. */
  version: Date;
}

type Approver = { tenantId: string; id: string };
type Proof = { challengeToken?: string; code?: string };

/**
 * The emailed code every approval needs. Refusals use 422 and 410 rather than
 * 401, which the web app would take to mean the user was signed out.
 */
@Injectable()
export class ApprovalCodeService {
  private readonly logger = new Logger(ApprovalCodeService.name);

  constructor(
    private readonly client: ApprovalCodeClient,
    private readonly prisma: PrismaService,
  ) {}

  /** The company's choice. A company that never chose is asked for codes. */
  async settings(tenantId: string) {
    const row = await this.prisma.inventorySettings.findUnique({ where: { tenantId } });
    return {
      requireCode: row?.requireApprovalCode ?? true,
      updatedBy: row?.updatedBy ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
  }

  /** Turning the codes off needs a code itself; turning them on does not. */
  async changeSetting(user: Approver, requireCode: boolean, proof: Proof) {
    const current = await this.settings(user.tenantId);
    if (current.requireCode === requireCode) return current;
    if (!requireCode) await this.confirm(user, this.settingRecord(user, current.updatedAt), proof);
    const data = { requireApprovalCode: requireCode, updatedBy: user.id };
    await this.prisma.inventorySettings.upsert({
      where: { tenantId: user.tenantId },
      create: { tenantId: user.tenantId, ...data },
      update: data,
    });
    return this.settings(user.tenantId);
  }

  async sendForSetting(user: Approver) {
    const { updatedAt } = await this.settings(user.tenantId);
    return this.send(user, this.settingRecord(user, updatedAt), 'turn off approval codes');
  }

  /** Lets an approval through without a code only when the company has turned codes off. */
  async confirmApproval(user: Approver, record: ApprovalRecord, proof: Proof) {
    if ((await this.settings(user.tenantId)).requireCode) await this.confirm(user, record, proof);
  }

  private settingRecord(user: Approver, updatedAt: Date | null): ApprovalRecord {
    return { action: 'APPROVAL_SETTING', id: user.tenantId, version: updatedAt ?? new Date(0) };
  }

  /** Emails the approver a code. `subject` is how the email names the record. */
  async send(user: Approver, record: ApprovalRecord, subject: string) {
    const result = await this.reach(() =>
      this.client.start(user.tenantId, { ...this.subjectOf(user, record), subject }),
    );
    if (!result.ok) {
      throw new HttpException(
        'Too many approval codes requested. Please try again in 15 minutes.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return { challengeToken: result.challengeToken, maskedEmail: result.maskedEmail };
  }

  /** Throws unless the code is right for this approver and record. Uses it up. */
  async confirm(user: Approver, record: ApprovalRecord, proof: Proof) {
    const { challengeToken, code } = proof;
    if (!challengeToken || !code) {
      throw new UnprocessableEntityException('Enter the code emailed to you to continue.');
    }
    const result = await this.reach(() =>
      this.client.verify(user.tenantId, {
        ...this.subjectOf(user, record),
        challengeToken,
        code,
      }),
    );
    if (result.ok) return;
    if (result.reason === 'WRONG_CODE') {
      const left = result.attemptsLeft;
      throw new UnprocessableEntityException(
        `Incorrect code. ${left} attempt${left === 1 ? '' : 's'} remaining.`,
      );
    }
    throw new GoneException('This code can no longer be used. Send a new one.');
  }

  private subjectOf(user: Approver, record: ApprovalRecord): ApprovalSubject {
    return {
      userId: user.id,
      action: record.action,
      subjectId: record.id,
      subjectVersion: record.version.toISOString(),
    };
  }

  // Nothing is approved if the code cannot be checked.
  private async reach<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      this.logger.error('Approval code request to auth-service failed', error);
      throw new ServiceUnavailableException(
        'Verification is unavailable right now. Please try again.',
      );
    }
  }
}

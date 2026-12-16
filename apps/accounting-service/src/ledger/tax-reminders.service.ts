import { Injectable, Logger } from '@nestjs/common';
import { InternalServiceClient } from '@work-phelo/internal-auth';
import { PrismaService } from '../prisma/prisma.service';
import { TaxObligationsService } from './tax-obligations.service';

interface Recipients {
  tenantName: string;
  tenantSlug: string;
  recipients: { userId: string; email: string; firstName: string }[];
}

/**
 * Sends the tax payment reminders: once on the reminder day and once on the deadline. This decides
 * what is due and who to tell; notification-service delivers it and never repeats one, so running
 * this again on the same day is safe.
 */
@Injectable()
export class TaxRemindersService {
  private readonly logger = new Logger(TaxRemindersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly obligations: TaxObligationsService,
  ) {}

  async sendDue(now: Date = new Date()) {
    const tenants = await this.prisma.taxType.findMany({
      where: { isActive: true, reminderEnabled: true },
      select: { tenantId: true },
      distinct: ['tenantId'],
    });
    for (const { tenantId } of tenants) {
      try {
        await this.sendForTenant(tenantId, now);
      } catch (error) {
        this.logger.error(
          `Tax reminders failed for tenant ${tenantId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async sendForTenant(tenantId: string, now: Date) {
    const due = await this.obligations.listObligations(tenantId, now);
    if (due.length === 0) return;

    const audience = await this.client(
      'auth-service',
      process.env.AUTH_SERVICE_URL,
    ).get<Recipients>(`/internal/tenants/${tenantId}/tax-reminder-recipients`);
    if (audience.recipients.length === 0) return;

    await this.client(
      'notification-service',
      process.env.NOTIFICATION_SERVICE_URL,
    ).post('/api/internal/tax-reminders', {
      body: {
        tenantId,
        tenantName: audience.tenantName,
        tenantSlug: audience.tenantSlug,
        recipients: audience.recipients,
        taxes: due.map((tax) => ({
          taxTypeId: tax.taxTypeId,
          code: tax.code,
          name: tax.name,
          periodStart: tax.periodStart,
          periodEnd: tax.periodEnd,
          dueDate: tax.dueDate,
          dueToday: tax.daysUntil === 0,
          currency: tax.currency,
          amount: tax.amountOutstanding,
        })),
      },
    });
  }

  private client(targetName: string, baseUrl: string | undefined) {
    return new InternalServiceClient({
      serviceName: 'accounting-service',
      targetName,
      baseUrl,
      // Sending to several people takes longer than an ordinary call.
      timeoutMs: 60000,
    });
  }
}

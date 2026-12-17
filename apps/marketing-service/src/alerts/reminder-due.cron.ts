import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { MarketingNotifier } from './marketing-notifier.service';

/** How far back to look, so a short restart or broker outage does not lose a notification. */
const LOOKBACK_MS = 15 * 60 * 1000;

/** Announces a reminder to whoever the prospect or client is assigned to, when it falls due. */
@Injectable()
export class ReminderDueCron {
  private readonly logger = new Logger(ReminderDueCron.name);
  private readonly sent = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: MarketingNotifier,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async run(now = new Date()) {
    const since = new Date(now.getTime() - LOOKBACK_MS);
    for (const [key, dueAt] of this.sent) {
      if (dueAt < since.getTime()) this.sent.delete(key);
    }

    try {
      const rows = await this.prisma.marketingProspectFollowUp.findMany({
        where: { status: 'PENDING', dueAt: { gte: since, lte: now } },
        include: {
          prospect: { select: { companyName: true, assignedUserId: true } },
          client: { select: { companyName: true, assignedUserId: true } },
        },
      });
      for (const row of rows) {
        // Once a prospect is converted, the client's assignee looks after it.
        const record = row.client ?? row.prospect;
        const key = `reminder-due:${row.id}:${row.dueAt.toISOString()}`;
        if (!record || this.sent.has(key)) continue;
        const ok = await this.notifier.send([record.assignedUserId], {
          tenantId: row.tenantId,
          key,
          type: 'MARKETING_REMINDER_DUE',
          title: 'Reminder Due',
          message: `${record.companyName}${row.note ? `: ${row.note}` : ': your reminder is due.'}`,
          link: row.client ? '/marketing/clients' : '/marketing/prospects/all',
          entityType: 'reminder',
          entityId: row.id,
          priority: 'HIGH',
        });
        if (ok) this.sent.set(key, row.dueAt.getTime());
      }
    } catch (err) {
      this.logger.error(
        'Failed to check for due reminders',
        err instanceof Error ? err.stack : JSON.stringify(err),
      );
    }
  }
}

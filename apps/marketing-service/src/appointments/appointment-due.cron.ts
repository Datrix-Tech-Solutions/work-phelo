import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MarketingAppointmentStatus as Status } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { AppointmentNotifier } from './appointment-notifier.service';

/** How far back to look, so a short restart or broker outage does not lose a notification. */
const LOOKBACK_MS = 15 * 60 * 1000;

const SOON_MS = 30 * 60 * 1000;
const PENDING_WARNING_MS = 60 * 60 * 1000;

const day = (at: Date) =>
  new Date(`${at.toISOString().slice(0, 10)}T00:00:00.000Z`);

/**
 * Announces approved appointments shortly before and at their start time, and chases ones still
 * unapproved close to it. Appointment times are Ghana wall-clock times, which are UTC. There is no
 * tenant timezone yet.
 */
@Injectable()
export class AppointmentDueCron {
  private readonly logger = new Logger(AppointmentDueCron.name);
  /** Already sent by this process. The notification service also de-duplicates by event id. */
  private readonly sent = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: AppointmentNotifier,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async run(now = new Date()) {
    const since = new Date(now.getTime() - LOOKBACK_MS);
    for (const [key, startsAt] of this.sent) {
      if (startsAt < since.getTime()) this.sent.delete(key);
    }

    try {
      const rows = await this.prisma.marketingAppointment.findMany({
        where: {
          status: { in: [Status.APPROVED, Status.PENDING] },
          date: {
            gte: day(since),
            lte: day(new Date(now.getTime() + PENDING_WARNING_MS)),
          },
        },
      });
      for (const row of rows) {
        const date = row.date.toISOString().slice(0, 10);
        const startsAt = Date.parse(`${date}T${row.startTime}:00.000Z`);
        const wait = startsAt - now.getTime();
        const kind =
          row.status === Status.PENDING
            ? wait > 0 && wait <= PENDING_WARNING_MS && 'stillPending'
            : wait > 0
              ? wait <= SOON_MS && 'soon'
              : startsAt >= since.getTime() && 'due';
        if (!kind) continue;
        const key = `${kind}:${row.id}:${date}:${row.startTime}`;
        if (this.sent.has(key)) continue;
        if (await this.notifier[kind](row)) this.sent.set(key, startsAt);
      }
    } catch (err) {
      this.logger.error(
        'Failed to check for due appointments',
        err instanceof Error ? err.stack : JSON.stringify(err),
      );
    }
  }
}

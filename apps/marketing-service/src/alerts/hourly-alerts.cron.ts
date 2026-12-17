import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '../../prisma/generated/client';
import { MarketingCrmSettingsPermission as P } from '../crm-settings/crm-settings.permissions';
import { documentAlerts } from '../fleet/vehicle-documents';
import { PrismaService } from '../prisma/prisma.service';
import {
  SalesTargetsService,
  sumInvoiced,
} from '../sales-targets/sales-targets.service';
import { Alert, MarketingNotifier } from './marketing-notifier.service';

export const LOW_SMS_CREDITS = 100;
const TARGET_ENDING_DAYS = 3;
/** Older missed close dates are left alone, so switching this on does not flood anyone. */
const CLOSE_DATE_LOOKBACK_DAYS = 7;
const DAY_MS = 86_400_000;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const dayMonthYear = (date: Date) =>
  isoDay(date).split('-').reverse().join('/');
const addDays = (date: Date, days: number) =>
  new Date(Date.parse(isoDay(date)) + days * DAY_MS);

/**
 * Checks for things that are true for a while rather than happening at a moment: expiring vehicle
 * papers, missed close dates, low SMS credits and sales targets.
 */
@Injectable()
export class HourlyAlertsCron {
  private readonly logger = new Logger(HourlyAlertsCron.name);
  /** Already sent by this process. The notification service also de-duplicates by event id. */
  private readonly sent = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifier: MarketingNotifier,
    private readonly targets: SalesTargetsService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR)
  async run(now = new Date()) {
    await this.safely('vehicle papers', () => this.vehicleDocuments(now));
    await this.safely('close dates', () => this.closeDates(now));
    await this.safely('SMS credits', () => this.lowSmsCredits());
    await this.safely('sales targets', () => this.salesTargets(now));
  }

  async vehicleDocuments(now: Date) {
    const horizon = addDays(now, 30);
    const vehicles = await this.prisma.marketingFleetVehicle.findMany({
      where: {
        OR: [
          { insuranceExpiryDate: { lte: horizon } },
          { safetyCertificateExpiresOn: { lte: horizon } },
        ],
      },
    });
    for (const vehicle of vehicles) {
      for (const doc of documentAlerts(vehicle, now)) {
        // Announced at 30 days, again at 7, and once more when it has expired.
        const stage =
          doc.daysLeft < 0 ? 'expired' : doc.daysLeft <= 7 ? 'week' : 'month';
        const expired = stage === 'expired';
        await this.once(
          {
            tenantId: vehicle.tenantId,
            key: `vehicle-doc:${vehicle.id}:${doc.document}:${doc.expiresOn}:${stage}`,
            type: 'FLEET_DOCUMENT_EXPIRY',
            title: `${doc.label} ${expired ? 'Expired' : 'Expiring Soon'}`,
            message: `${doc.label} for ${vehicle.make} ${vehicle.model} (${vehicle.assetId}) ${expired ? 'expired' : 'expires'} on ${dayMonthYear(new Date(doc.expiresOn))}.`,
            link: '/marketing/fleet-management',
            entityType: 'vehicle',
            entityId: vehicle.id,
            priority: stage === 'month' ? 'NORMAL' : 'HIGH',
          },
          () => this.notifier.holders(vehicle.tenantId, P.FLEET_EDIT),
        );
      }
    }
  }

  async closeDates(now: Date) {
    const products = await this.prisma.marketingProspectProduct.findMany({
      where: {
        expectedCloseDate: {
          gte: addDays(now, -CLOSE_DATE_LOOKBACK_DAYS),
          lt: addDays(now, 0),
        },
        prospect: { client: { is: null } },
      },
      include: {
        prospect: {
          select: {
            id: true,
            tenantId: true,
            companyName: true,
            assignedUserId: true,
            pipelineStageId: true,
          },
        },
      },
    });
    if (!products.length) return;
    const won = await this.prisma.marketingPipelineStage.findMany({
      where: {
        id: { in: products.map((p) => p.prospect.pipelineStageId) },
        probability: { gte: 100 },
      },
      select: { id: true },
    });
    const wonIds = new Set(won.map((stage) => stage.id));

    for (const { prospect, expectedCloseDate } of products) {
      if (!expectedCloseDate || wonIds.has(prospect.pipelineStageId)) continue;
      await this.once(
        {
          tenantId: prospect.tenantId,
          key: `close-date:${prospect.id}:${isoDay(expectedCloseDate)}`,
          type: 'PROSPECT_CLOSE_DATE_PASSED',
          title: 'Expected Close Date Passed',
          message: `${prospect.companyName} was expected to close on ${dayMonthYear(expectedCloseDate)}. Update the date or the stage.`,
          link: '/marketing/prospects/all',
          entityType: 'prospect',
          entityId: prospect.id,
        },
        () => Promise.resolve([prospect.assignedUserId]),
      );
    }
  }

  async lowSmsCredits() {
    const wallets = await this.prisma.marketingSmsWallet.findMany({
      where: { availableCredits: { lt: LOW_SMS_CREDITS } },
    });
    for (const wallet of wallets) {
      // One warning per top-up. A wallet that never had credits is not "running low".
      const topUp = await this.prisma.marketingSmsCreditLedgerEntry.findFirst({
        where: {
          walletId: wallet.id,
          type: {
            in: [
              'INITIAL_ALLOCATION',
              'PLAN_ALLOCATION',
              'PURCHASE',
              'ADMIN_GRANT',
              'PROMOTIONAL',
            ],
          },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      if (!topUp) continue;
      await this.once(
        {
          tenantId: wallet.tenantId,
          key: `sms-low:${topUp.id}`,
          type: 'SMS_CREDITS_LOW',
          title: 'SMS Credits Running Low',
          message: `Only ${wallet.availableCredits} SMS credits are left.`,
          link: '/marketing/campaigns',
          entityType: 'smsWallet',
          entityId: wallet.id,
          priority: 'HIGH',
        },
        () => this.notifier.holders(wallet.tenantId, P.SMS_WALLET_VIEW),
      );
    }
  }

  async salesTargets(now: Date) {
    const today = addDays(now, 0);
    const rows = await this.prisma.marketingSalesTarget.findMany({
      // Yesterday's are included so a sale on the last day is still announced.
      where: { startDate: { lte: today }, endDate: { gte: addDays(now, -1) } },
    });
    const byTenant = new Map<string, typeof rows>();
    for (const row of rows) {
      byTenant.set(row.tenantId, [...(byTenant.get(row.tenantId) ?? []), row]);
    }

    for (const [tenantId, targets] of byTenant) {
      const invoices = await this.targets.invoiceRows(tenantId, {
        assignedUserId: { in: targets.map((t) => t.userId) },
      });
      for (const target of targets) {
        const achieved = new Prisma.Decimal(
          sumInvoiced(invoices, {
            userId: target.userId,
            productId: target.productId,
            from: isoDay(target.startDate),
            to: isoDay(target.endDate),
          }),
        );
        const amount = new Prisma.Decimal(target.amount);
        const reached = achieved.gte(amount);
        const daysLeft = (target.endDate.getTime() - today.getTime()) / DAY_MS;
        if (!reached && (daysLeft < 0 || daysLeft > TARGET_ENDING_DAYS))
          continue;

        const name = target.name ? `"${target.name}"` : 'A sales target';
        const percent = achieved.div(amount).times(100).toFixed(0);
        await this.once(
          {
            tenantId,
            key: reached
              ? `target-reached:${target.id}:${amount.toFixed(2)}`
              : `target-ending:${target.id}:${isoDay(target.endDate)}`,
            type: reached ? 'SALES_TARGET_REACHED' : 'SALES_TARGET_ENDING',
            title: reached
              ? 'Sales Target Reached'
              : 'Sales Target Ending Soon',
            message: reached
              ? `${name} has been reached.`
              : `${name} ends on ${dayMonthYear(target.endDate)} and is at ${percent}%.`,
            link: '/marketing/targets',
            entityType: 'salesTarget',
            entityId: target.id,
          },
          // The rep, and whoever set the target.
          () => Promise.resolve([target.userId, target.createdByUserId]),
        );
      }
    }
  }

  private async once(alert: Alert, recipients: () => Promise<string[]>) {
    if (this.sent.has(alert.key)) return;
    if (await this.notifier.send(await recipients(), alert)) {
      this.sent.add(alert.key);
    }
  }

  private async safely(what: string, check: () => Promise<void>) {
    try {
      await check();
    } catch (err) {
      this.logger.error(
        `Failed to check ${what}`,
        err instanceof Error ? err.stack : JSON.stringify(err),
      );
    }
  }
}

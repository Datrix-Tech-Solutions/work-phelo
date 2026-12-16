import { createHash } from 'crypto';
import { Injectable } from '@nestjs/common';
import { EmailService } from '../channels/email.service';
import { InAppNotificationsService } from '../in-app-notifications/in-app-notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  TaxReminderRecipientDto,
  TaxRemindersDto,
  TaxReminderTaxDto,
} from './dto/tax-reminders.dto';

const formatDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const formatMoney = (tax: TaxReminderTaxDto) =>
  `${tax.currency} ${Number(tax.amount).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

/** One reminder for a tax, period and stage, for each person. */
const reminderKey = (userId: string, tax: TaxReminderTaxDto) =>
  `tax:${userId}:${tax.taxTypeId}:${tax.periodEnd}:${tax.dueToday ? 'deadline' : 'reminder'}`;

/**
 * Delivers tax payment reminders in the app and by email. Each tax gets one notification per stage;
 * the email gathers a person's taxes of the same stage into one, to save email credits.
 */
@Injectable()
export class TaxReminderService {
  constructor(
    private readonly email: EmailService,
    private readonly inApp: InAppNotificationsService,
    private readonly prisma: PrismaService,
  ) {}

  async deliver(dto: TaxRemindersDto) {
    let emails = 0;
    for (const recipient of dto.recipients) {
      for (const tax of dto.taxes) {
        // The event id is unique, so a repeat is ignored.
        await this.inApp.create({
          eventId: reminderKey(recipient.userId, tax),
          tenantId: dto.tenantId,
          recipientUserId: recipient.userId,
          type: 'TAX_PAYMENT_REMINDER',
          title: tax.dueToday
            ? `${tax.name} is due today`
            : `${tax.name} is due on ${formatDay(tax.dueDate)}`,
          message: `${formatMoney(tax)} is still to be paid.`,
          link: '/accounting/settings/tax-types',
          entityType: 'TaxType',
          entityId: tax.taxTypeId,
          sourceService: 'accounting-service',
        });
      }
      // Off unless switched on, so that testing costs no email credits.
      if (process.env.TAX_REMINDER_EMAILS_ENABLED !== 'true') continue;
      for (const dueToday of [false, true]) {
        const taxes = dto.taxes.filter((tax) => tax.dueToday === dueToday);
        if (await this.sendEmail(dto, recipient, taxes, dueToday)) emails += 1;
      }
    }
    return { emails };
  }

  private async sendEmail(
    dto: TaxRemindersDto,
    recipient: TaxReminderRecipientDto,
    taxes: TaxReminderTaxDto[],
    dueToday: boolean,
  ) {
    const unsent: TaxReminderTaxDto[] = [];
    for (const tax of taxes) {
      const already = await this.prisma.notificationLog.findFirst({
        where: {
          tenantId: dto.tenantId,
          channel: 'EMAIL',
          status: 'SENT',
          metadata: {
            path: ['reminderKeys'],
            array_contains: [reminderKey(recipient.userId, tax)],
          },
        },
      });
      if (!already) unsent.push(tax);
    }
    if (unsent.length === 0) return false;

    const keys = unsent.map((tax) => reminderKey(recipient.userId, tax));
    const sent = await this.email.sendTaxReminderEmail(
      recipient.email,
      {
        recipientFirstName: recipient.firstName,
        companyName: dto.tenantName,
        tenantSlug: dto.tenantSlug,
        dueToday,
        lines: unsent.map((tax) => ({
          code: tax.code,
          name: tax.name,
          period: `${formatDay(tax.periodStart)} – ${formatDay(tax.periodEnd)}`,
          dueDate: formatDay(tax.dueDate),
          amount: formatMoney(tax),
        })),
      },
      createHash('sha256').update(keys.join('|')).digest('hex'),
    );
    // There is no tax type of notification yet; the metadata says what this was.
    await this.prisma.notificationLog.create({
      data: {
        userId: recipient.userId,
        tenantId: dto.tenantId,
        type: 'PUSH_GENERAL',
        channel: 'EMAIL',
        recipient: recipient.email,
        subject: dueToday ? 'Tax due today' : 'Tax payment reminder',
        status: sent ? 'SENT' : 'FAILED',
        sentAt: sent ? new Date() : undefined,
        metadata: { kind: 'TAX_REMINDER', reminderKeys: keys },
      },
    });
    return sent;
  }
}

import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TaxRemindersService } from './tax-reminders.service';

@Injectable()
export class TaxRemindersCron {
  private readonly logger = new Logger(TaxRemindersCron.name);

  constructor(private readonly reminders: TaxRemindersService) {}

  /** In the morning, and again at midday for anything that failed the first time. */
  @Cron('0 0 7,12 * * *', { timeZone: 'UTC' })
  async sendDueReminders() {
    try {
      await this.reminders.sendDue();
    } catch (error) {
      this.logger.error('Tax reminder run failed', error);
    }
  }
}

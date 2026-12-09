import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BudgetsService } from './budgets.service';

@Injectable()
export class BudgetRolloverCron {
  private readonly logger = new Logger(BudgetRolloverCron.name);

  constructor(private readonly budgets: BudgetsService) {}

  /** Shortly after midnight UTC, create the next draft for repeating budgets that are about to
   *  roll into a new period (and catch up any missed while the service was down). */
  @Cron('0 10 0 * * *', { timeZone: 'UTC' })
  async rollOver() {
    try {
      await this.budgets.rolloverDue();
    } catch (error) {
      this.logger.error('Budget rollover run failed', error);
    }
  }
}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SalesTargetsModule } from '../sales-targets/sales-targets.module';
import { AlertsModule } from './alerts.module';
import { HourlyAlertsCron } from './hourly-alerts.cron';
import { ReminderDueCron } from './reminder-due.cron';

@Module({
  imports: [PrismaModule, AlertsModule, SalesTargetsModule],
  providers: [ReminderDueCron, HourlyAlertsCron],
})
export class AlertChecksModule {}

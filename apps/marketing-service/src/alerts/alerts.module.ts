import { Module } from '@nestjs/common';
import { MessagingModule } from '../messaging/messaging.module';
import { MarketingNotifier } from './marketing-notifier.service';

@Module({
  imports: [MessagingModule],
  providers: [MarketingNotifier],
  exports: [MarketingNotifier],
})
export class AlertsModule {}

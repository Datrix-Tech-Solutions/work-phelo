import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../prisma/prisma.module';
import { CalendarOAuthClient } from './calendar-oauth.client';
import { CalendarTokenCipher } from './calendar-token.cipher';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';
import { CalendarSyncService } from './calendar-sync.service';
import { GoogleCalendarClient } from './google-calendar.client';
import { OutlookCalendarClient } from './outlook-calendar.client';

@Module({
  imports: [AuthModule, PrismaModule],
  controllers: [CalendarController],
  providers: [
    CalendarService,
    CalendarSyncService,
    CalendarOAuthClient,
    CalendarTokenCipher,
    OutlookCalendarClient,
    GoogleCalendarClient,
  ],
  exports: [CalendarSyncService],
})
export class CalendarModule {}

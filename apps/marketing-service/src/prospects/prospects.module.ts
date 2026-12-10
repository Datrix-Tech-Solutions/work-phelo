import { Module } from '@nestjs/common';
import { AssigneesModule } from '../assignees/assignees.module';
import { AuthDirectoryClient } from '../appointments/auth-directory.client';
import { AuthModule } from '../auth/auth.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ClientWonNotifier } from './client-won-notifier.service';
import { ProspectFollowUpsController } from './prospect-follow-ups.controller';
import { ProspectsController } from './prospects.controller';
import { ProspectsService } from './prospects.service';

@Module({
  imports: [AuthModule, PrismaModule, AssigneesModule, MessagingModule],
  controllers: [ProspectsController, ProspectFollowUpsController],
  providers: [ProspectsService, ClientWonNotifier, AuthDirectoryClient],
})
export class ProspectsModule {}

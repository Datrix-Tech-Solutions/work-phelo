import { Module, forwardRef } from '@nestjs/common';
import {
  RecruitmentController,
  RecruitmentPublicController,
} from './recruitment.controller';
import { RecruitmentService } from './recruitment.service';
import { RecruitmentDocumentsService } from './recruitment-documents.service';
import {
  RecruitmentPublicDocumentsController,
  RecruitmentCandidateDocumentsController,
} from './recruitment-documents.controller';
import { RabbitMQModule } from '../messaging/rabbitmq.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RecruitmentNotifier } from './recruitment-notifier.service';
import { CryptoModule } from '../crypto/crypto.module';
import { RecruitmentInterviewNotesController } from './recruitment-interview-notes.controller';
import { RecruitmentInterviewNotesService } from './recruitment-interview-notes.service';
import { RecruitmentInterviewOverviewController } from './recruitment-interview-overview.controller';
import { RecruitmentInterviewOverviewService } from './recruitment-interview-overview.service';
import { EmployeeDocumentStorageService } from '../common/employee-document-storage.service';

@Module({
  imports: [
    forwardRef(() => RabbitMQModule),
    NotificationsModule,
    CryptoModule,
  ],
  controllers: [
    RecruitmentController,
    RecruitmentPublicController,
    RecruitmentPublicDocumentsController,
    RecruitmentCandidateDocumentsController,
    RecruitmentInterviewNotesController,
    RecruitmentInterviewOverviewController,
  ],
  providers: [
    RecruitmentService,
    RecruitmentNotifier,
    RecruitmentDocumentsService,
    RecruitmentInterviewNotesService,
    RecruitmentInterviewOverviewService,
    EmployeeDocumentStorageService,
  ],
  exports: [RecruitmentService],
})
export class RecruitmentModule {}

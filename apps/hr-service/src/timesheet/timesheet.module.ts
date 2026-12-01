import { Module } from '@nestjs/common';
import { CryptoModule } from '../crypto/crypto.module';
import { ProjectsModule } from '../projects/projects.module';
import { TimeInvoicesController } from './time-invoices.controller';
import { TimeInvoicesService } from './time-invoices.service';
import { TimeClientsController } from './time-clients.controller';
import { TimeClientsService } from './time-clients.service';
import { TimeEntriesController } from './time-entries.controller';
import { TimeEntriesService } from './time-entries.service';
import { TimeLocksController } from './time-locks.controller';
import { TimeLocksService } from './time-locks.service';
import { TimeProgrammesController } from './time-programmes.controller';
import { TimeProgrammesService } from './time-programmes.service';

/** Time Sheet. Not to be confused with `time`, which is attendance and clocking. */
@Module({
  imports: [CryptoModule, ProjectsModule],
  controllers: [
    TimeProgrammesController,
    TimeClientsController,
    TimeEntriesController,
    TimeLocksController,
    TimeInvoicesController,
  ],
  providers: [
    TimeProgrammesService,
    TimeClientsService,
    TimeEntriesService,
    TimeLocksService,
    TimeInvoicesService,
  ],
})
export class TimesheetModule {}

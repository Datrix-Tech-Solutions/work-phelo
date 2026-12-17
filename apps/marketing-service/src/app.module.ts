import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AlertChecksModule } from './alerts/alert-checks.module';
import { AssigneesModule } from './assignees/assignees.module';
import { CalendarModule } from './calendar/calendar.module';
import { CampaignsModule } from './campaigns/campaigns.module';
import { ClientsModule } from './clients/clients.module';
import { FleetModule } from './fleet/fleet.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ReportsModule } from './reports/reports.module';
import { CrmSettingsModule } from './crm-settings/crm-settings.module';
import { HealthModule } from './health/health.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProspectsModule } from './prospects/prospects.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { RequestsModule } from './requests/requests.module';
import { SalesTargetsModule } from './sales-targets/sales-targets.module';
import { SmsModule } from './sms/sms.module';
import { TransportOfficersModule } from './transport-officers/transport-officers.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    HealthModule,
    PrismaModule,
    CrmSettingsModule,
    ProspectsModule,
    ClientsModule,
    AssigneesModule,
    CampaignsModule,
    FleetModule,
    AppointmentsModule,
    CalendarModule,
    RequestsModule,
    SalesTargetsModule,
    DashboardModule,
    ReportsModule,
    SmsModule,
    TransportOfficersModule,
    AlertChecksModule,
  ],
})
export class AppModule {}

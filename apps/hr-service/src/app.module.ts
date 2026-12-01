import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_PIPE } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from './prisma/prisma.module';
import { DepartmentsModule } from './departments/departments.module';
import { BranchesModule } from './branches/branches.module';
import { EmployeesModule } from './employees/employees.module';
import { LeaveModule } from './leave/leave.module';
import { TimeModule } from './time/time.module';
import { PayrollModule } from './payroll/payroll.module';
import { PayrollConfigurationModule } from './payroll-configuration/payroll-configuration.module';
import { PayrollGroupsModule } from './payroll-groups/payroll-groups.module';
import { PayrollRunsModule } from './payroll-runs/payroll-runs.module';
import { AppraisalsModule } from './appraisals/appraisals.module';
import { AppraisalGoalsModule } from './appraisal-goals/appraisal-goals.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { ReportsModule } from './reports/reports.module';
import { RabbitMQModule } from './messaging/rabbitmq.module';
import { AnnouncementsModule } from './announcements/announcements.module';
import { NotificationsModule } from './notifications/notifications.module';
import { SchedulingModule } from './scheduling/scheduling.module';
import { AssetsModule } from './assets/assets.module';
import { DirectoryModule } from './directory/directory.module';
import { CompanyPoliciesModule } from './company-policies/company-policies.module';
import { ModuleGuard } from './auth/guards/module.guard';
import { FeatureGuard } from './auth/guards/feature.guard';
import { RabbitMQSetupService } from './messaging/rabbitmq-setup.service';
import { HealthModule } from './health/health.module';
import { SettingsModule } from './settings/settings.module';
import { ProjectsModule } from './projects/projects.module';
import { TimesheetModule } from './timesheet/timesheet.module';
import { HrImportsModule } from './imports/hr-imports.module';
import { BulkImportModule } from './bulk-import/bulk-import.module';
import { RecruitmentModule } from './recruitment/recruitment.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: {
          url: configService.getOrThrow<string>('REDIS_URL'),
        },
      }),
    }),
    PrismaModule,
    DepartmentsModule,
    BranchesModule,
    EmployeesModule,
    LeaveModule,
    TimeModule,
    PayrollModule,
    PayrollConfigurationModule,
    PayrollGroupsModule,
    PayrollRunsModule,
    AppraisalsModule,
    AppraisalGoalsModule,
    DashboardModule,
    ReportsModule,
    AssetsModule,
    DirectoryModule,
    CompanyPoliciesModule,
    RabbitMQModule,
    AnnouncementsModule,
    NotificationsModule,
    SchedulingModule,
    HealthModule,
    SettingsModule,
    ProjectsModule,
    TimesheetModule,
    HrImportsModule,
    BulkImportModule,
    RecruitmentModule,
  ],
  providers: [
    RabbitMQSetupService,
    ModuleGuard,
    FeatureGuard,
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    },
  ],
})
export class AppModule {}

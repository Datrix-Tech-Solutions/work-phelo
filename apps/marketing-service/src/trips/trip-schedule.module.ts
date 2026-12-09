import { Module } from '@nestjs/common';
import { VehicleDirectoryModule } from '../fleet/vehicle-directory.module';
import { PrismaModule } from '../prisma/prisma.module';
import { TripScheduleService } from './trip-schedule.service';

@Module({
  imports: [PrismaModule, VehicleDirectoryModule],
  providers: [TripScheduleService],
  exports: [TripScheduleService],
})
export class TripScheduleModule {}

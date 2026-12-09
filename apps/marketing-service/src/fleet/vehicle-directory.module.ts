import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { HrFleetClient } from './hr-fleet.client';
import { VehicleDirectory } from './vehicle-directory.service';

@Module({
  imports: [PrismaModule],
  providers: [HrFleetClient, VehicleDirectory],
  exports: [VehicleDirectory],
})
export class VehicleDirectoryModule {}

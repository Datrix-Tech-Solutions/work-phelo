import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { RequestUser } from '@work-phelo/types';
import { ArrayMaxSize, ArrayNotEmpty, ArrayUnique, IsUUID, ValidateIf } from 'class-validator';
import { RequireModule } from '../auth/decorators/module.decorator';
import { PermissionExempt } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { WarehouseStaffService } from './warehouse-staff.service';

export class AddWarehouseStaffDto {
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  userIds!: string[];
}

export class SetWarehouseManagerDto {
  /** null removes the manager. */
  @ValidateIf((dto: SetWarehouseManagerDto) => dto.userId !== null)
  @IsUUID()
  userId!: string | null;
}

type UserRequest = { user: RequestUser };

@ApiTags('Inventory - Warehouse staff')
@ApiBearerAuth('access-token')
@Controller('warehouse-staff')
@UseGuards(JwtAuthGuard, ModuleGuard, PermissionsGuard)
@RequireModule('operations')
@PermissionExempt(
  'service-policy',
  'WarehouseStaffService allows admins, and the manager of the warehouse concerned.',
)
export class WarehouseStaffController {
  constructor(private readonly staff: WarehouseStaffService) {}

  @Get('access')
  access(@Req() req: UserRequest) {
    return this.staff.access(req.user);
  }

  @Get('candidates')
  candidates(@Req() req: UserRequest) {
    return this.staff.candidates(req.user);
  }

  @Get(':locationId')
  list(@Req() req: UserRequest, @Param('locationId', ParseUUIDPipe) locationId: string) {
    return this.staff.list(req.user, locationId);
  }

  @Post(':locationId')
  add(
    @Req() req: UserRequest,
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: AddWarehouseStaffDto,
  ) {
    return this.staff.addStaff(req.user, locationId, dto.userIds);
  }

  @Put(':locationId/manager')
  setManager(
    @Req() req: UserRequest,
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Body() dto: SetWarehouseManagerDto,
  ) {
    return this.staff.setManager(req.user, locationId, dto.userId);
  }

  @Delete(':locationId/:userId')
  @HttpCode(204)
  remove(
    @Req() req: UserRequest,
    @Param('locationId', ParseUUIDPipe) locationId: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.staff.removeStaff(req.user, locationId, userId);
  }
}

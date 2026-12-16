import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { RequestUser } from '@work-phelo/types';
import { RequireModule } from '../auth/decorators/module.decorator';
import { PermissionExempt } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { CalendarService } from './calendar.service';
import { CalendarSyncService } from './calendar-sync.service';
import {
  CompleteCalendarConnectionDto,
  StartCalendarConnectionDto,
} from './dto/calendar.dto';

type AuthedRequest = Request & { user: RequestUser };

/** Anyone who can book an appointment may connect their own calendar. */
@Controller('calendar')
@ApiTags('Marketing - Calendar')
@ApiCookieAuth('access_token')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ModuleGuard, PermissionsGuard)
@RequireModule('marketing')
export class CalendarController {
  constructor(
    private readonly service: CalendarService,
    private readonly syncService: CalendarSyncService,
  ) {}

  @PermissionExempt(
    'self-service',
    'CalendarController.status only reads or changes the calendar connection of the caller.',
  )
  @Get('connection')
  @ApiOperation({
    summary: 'Your calendar connection and the providers set up',
  })
  status(@Req() request: AuthedRequest) {
    return this.service.status(request.user);
  }

  @PermissionExempt(
    'self-service',
    'CalendarController.start only reads or changes the calendar connection of the caller.',
  )
  @Post('connect/start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get the Google or Microsoft sign-in address' })
  start(
    @Body() dto: StartCalendarConnectionDto,
    @Req() request: AuthedRequest,
  ) {
    return this.service.start(request.user, dto.provider);
  }

  @PermissionExempt(
    'self-service',
    'CalendarController.complete only reads or changes the calendar connection of the caller.',
  )
  @Post('connect/complete')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Finish connecting with the returned code' })
  complete(
    @Body() dto: CompleteCalendarConnectionDto,
    @Req() request: AuthedRequest,
  ) {
    return this.service.complete(request.user, dto);
  }

  @PermissionExempt(
    'self-service',
    'CalendarController.sync only writes the appointments of the caller to their own calendar.',
  )
  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Copy your upcoming appointments to your calendar' })
  sync(@Req() request: AuthedRequest) {
    return this.syncService.syncMine(request.user);
  }

  @PermissionExempt(
    'self-service',
    'CalendarController.disconnect only reads or changes the calendar connection of the caller.',
  )
  @Delete('connection')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Disconnect your calendar' })
  disconnect(@Req() request: AuthedRequest) {
    return this.service.disconnect(request.user);
  }
}

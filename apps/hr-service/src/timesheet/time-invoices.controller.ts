import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { RequestUser } from '@work-phelo/types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { FeatureGuard } from '../auth/guards/feature.guard';
import { RequireFeature } from '../auth/decorators/feature.decorator';
import { RequireModule } from '../auth/decorators/module.decorator';
import { PermissionExempt } from '../auth/decorators/permissions.decorator';
import { TimeInvoicesService } from './time-invoices.service';
import {
  ConfirmTimeInvoiceDto,
  RaiseTimeInvoiceDto,
  ReserveTimeInvoiceDto,
  TimeInvoiceOptionsQueryDto,
} from './dto/time-invoice.dto';

type Req_ = Request & { user: RequestUser };

@ApiTags('Time Sheet invoices')
@Controller('timesheet/invoices')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'timesheet')
@ApiBearerAuth('access-token')
export class TimeInvoicesController {
  constructor(private readonly invoices: TimeInvoicesService) {}

  @PermissionExempt(
    'service-policy',
    'TimeInvoicesController.findAll delegates caller and tenant scope to its existing policy checks.',
  )
  @Get()
  @ApiOperation({ summary: 'List the invoices visible to the current user' })
  findAll(@Req() req: Req_) {
    return this.invoices.findAll(req.user.tenantId, req.user);
  }

  @PermissionExempt(
    'service-policy',
    'TimeInvoicesController.options delegates caller and tenant scope to its existing policy checks.',
  )
  @Get('options')
  @ApiOperation({ summary: 'What the invoice form offers for a client' })
  options(@Query() query: TimeInvoiceOptionsQueryDto, @Req() req: Req_) {
    return this.invoices.options(req.user.tenantId, req.user, query.clientId);
  }

  @PermissionExempt(
    'service-policy',
    'TimeInvoicesController.raise delegates caller and tenant scope to its existing policy checks.',
  )
  @Post()
  @ApiOperation({ summary: 'Raise an invoice in Accounting as a draft' })
  raise(@Body() dto: RaiseTimeInvoiceDto, @Req() req: Req_) {
    return this.invoices.raise(req.user.tenantId, req.user, dto);
  }

  @PermissionExempt(
    'service-policy',
    'TimeInvoicesController.reserve delegates caller and tenant scope to its existing policy checks.',
  )
  @Post('reserve')
  @ApiOperation({
    summary: 'Hold a marketing client invoice while marketing sends it',
  })
  reserve(@Body() dto: ReserveTimeInvoiceDto, @Req() req: Req_) {
    return this.invoices.reserve(req.user.tenantId, req.user, dto);
  }

  @PermissionExempt(
    'service-policy',
    'TimeInvoicesController.confirm delegates caller and tenant scope to its existing policy checks.',
  )
  @Patch(':id/sent')
  @ApiOperation({
    summary: 'Keep the Accounting transaction of an invoice marketing sent',
  })
  confirm(
    @Param('id') id: string,
    @Body() dto: ConfirmTimeInvoiceDto,
    @Req() req: Req_,
  ) {
    return this.invoices.confirm(
      req.user.tenantId,
      req.user,
      id,
      dto.transactionId,
    );
  }

  @PermissionExempt(
    'service-policy',
    'TimeInvoicesController.cancel delegates caller and tenant scope to its existing policy checks.',
  )
  @Delete(':id')
  @ApiOperation({ summary: 'Drop an invoice that never reached Accounting' })
  cancel(@Param('id') id: string, @Req() req: Req_) {
    return this.invoices.cancel(req.user.tenantId, req.user, id);
  }
}

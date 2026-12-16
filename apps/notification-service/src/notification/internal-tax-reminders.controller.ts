import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { InternalServiceAuthGuard } from '@work-phelo/internal-auth';
import { TaxRemindersDto } from './dto/tax-reminders.dto';
import { TaxReminderService } from './tax-reminder.service';

/** Called by accounting-service only; the gateway does not expose it. */
@ApiExcludeController()
@UseGuards(InternalServiceAuthGuard)
@Controller('internal/tax-reminders')
export class InternalTaxRemindersController {
  constructor(private readonly reminders: TaxReminderService) {}

  @Post()
  @HttpCode(200)
  deliver(@Body() dto: TaxRemindersDto) {
    return this.reminders.deliver(dto);
  }
}

import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Request } from 'express';
import { RequestUser } from '@work-phelo/types';
import { RequireModule } from '../auth/decorators/module.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AccountingPermission } from './accounting.permissions';
import {
  AccountActivityReportQueryDto,
  BalanceSheetReportQueryDto,
  CashFlowReportQueryDto,
  GeneralLedgerReportQueryDto,
  IncomeSeriesReportQueryDto,
  IncomeStatementReportQueryDto,
  TrialBalanceReportQueryDto,
} from './dto/accounting-reports.dto';
import { ReportsService } from './reports.service';

@Controller('reports')
@ApiTags('Accounting - Financial Reports')
@ApiCookieAuth('access_token')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard, ModuleGuard, PermissionsGuard)
@RequireModule('accounting')
export class ReportsController {
  constructor(private readonly service: ReportsService) {}

  @Get('general-ledger')
  @ApiOperation({
    summary: 'Run the enhanced General Ledger report',
    description:
      'Returns base-currency opening balance, movements, closing balance and posted journal lines with optional account, date, period, cost centre, subledger and currency filters.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  generalLedger(
    @Query() query: GeneralLedgerReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.generalLedger(request.user.tenantId, query);
  }

  @Get('account-activity')
  @ApiOperation({
    summary: 'Run the Account Activity report',
    description:
      'Posted activity for any mix of accounts, account groups, classifications and account types. Returns per-account opening balance, movements and closing balance, plus one page of lines in date order, each with that account’s running balance.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  accountActivity(
    @Query() query: AccountActivityReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.accountActivity(request.user.tenantId, query);
  }

  @Get('trial-balance')
  @ApiOperation({
    summary: 'Run the Trial Balance report',
    description:
      'Groups GL account debit and credit balances by account category as of a selected date or fiscal period.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  trialBalance(
    @Query() query: TrialBalanceReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.trialBalance(request.user.tenantId, query);
  }

  @Get('income-statement')
  @ApiOperation({
    summary: 'Run the Income Statement report',
    description:
      'Summarizes revenue, expenses and net profit/loss for a date range, fiscal period and optional cost centre.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  incomeStatement(
    @Query() query: IncomeStatementReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.incomeStatement(request.user.tenantId, query);
  }

  @Get('income-series')
  @ApiOperation({
    summary: 'Revenue and expenses for several date ranges at once',
    description:
      'Totals only, using the same rules as the Income Statement, for charting revenue against expenses over consecutive periods in one request.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  incomeSeries(
    @Query() query: IncomeSeriesReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.incomeSeries(request.user.tenantId, query);
  }

  @Get('cash-flow-series')
  @ApiOperation({
    summary: 'Cash flow totals for several date ranges at once',
    description:
      'Operating, investing and financing totals and the net change in cash for each range, using the Cash Flow Statement rules, for charting cash flow over consecutive periods in one request.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  cashFlowSeries(
    @Query() query: IncomeSeriesReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.cashFlowSeries(request.user.tenantId, query);
  }

  @Get('balance-sheet')
  @ApiOperation({
    summary: 'Run the Balance Sheet report',
    description:
      'Summarizes asset, liability and equity balances as of a selected date or fiscal period.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  balanceSheet(
    @Query() query: BalanceSheetReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.balanceSheet(request.user.tenantId, query);
  }

  @Get('cash-flow-statement')
  @ApiOperation({
    summary: 'Run the Cash Flow Statement report (indirect method)',
    description:
      'Starts from Net Income and classifies every other account as Operating, Investing or Financing (defaulting asset/liability/equity accounts to Operating); Cash & Bank accounts are excluded and instead make up the opening/closing cash figures.',
  })
  @RequirePermissions(AccountingPermission.LEDGER_VIEW)
  cashFlowStatement(
    @Query() query: CashFlowReportQueryDto,
    @Req() request: Request & { user: RequestUser },
  ) {
    return this.service.cashFlowStatement(request.user.tenantId, query);
  }
}

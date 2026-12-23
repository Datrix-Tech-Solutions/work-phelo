import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { Prisma } from '../../prisma/generated/client';
import {
  buildPayslipDoc,
  payslipFileName,
  type PayslipEmployeeInfo,
  type PayslipItem,
  type PayslipYTD,
} from '@work-phelo/payslip-pdf';
import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMQPublisher } from '../messaging/rabbitmq.publisher';
import { FieldEncryptionService } from '../crypto/field-encryption.service';

type Money = { toString(): string };

const ITEM_INCLUDE = {
  allowanceItems: true,
  deductionItems: true,
  payrollRun: true,
  employee: {
    include: {
      department: { select: { name: true } },
      branch: true,
    },
  },
} as const;

type LoadedItem = Prisma.PayrollItemGetPayload<{
  include: typeof ITEM_INCLUDE;
}>;

/**
 * Builds each payslip PDF on the server, from the stored payroll figures, and queues it for
 * email. Only paid runs can be shared. Recipients come from the employee record, never from
 * the request.
 */
@Injectable()
export class PayslipShareService {
  private readonly logger = new Logger(PayslipShareService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitmq: RabbitMQPublisher,
    private readonly encryption: FieldEncryptionService,
  ) {}

  async shareItem(tenantId: string, itemId: string, actor: RequestUser) {
    const item = await this.prisma.payrollItem.findFirst({
      where: { id: itemId, tenantId },
      include: ITEM_INCLUDE,
    });
    if (!item) throw new NotFoundException('Payslip not found');
    const ytd = await this.ytdByEmployee(tenantId, [item.employeeId], item);
    await this.queue(item, ytd.get(item.employeeId), actor);
    return { queued: true as const };
  }

  async shareRun(tenantId: string, runId: string, actor: RequestUser) {
    const run = await this.prisma.payrollRun.findFirst({
      where: { id: runId, tenantId },
      select: { id: true },
    });
    if (!run) throw new NotFoundException('Payroll run not found');

    const items = await this.prisma.payrollItem.findMany({
      where: { payrollRunId: runId, tenantId },
      include: ITEM_INCLUDE,
      orderBy: { createdAt: 'asc' },
    });
    if (items.length === 0) return { queued: 0, noEmail: 0, failed: 0 };

    const ytd = await this.ytdByEmployee(
      tenantId,
      items.map((i) => i.employeeId),
      items[0],
    );

    let queued = 0;
    let noEmail = 0;
    let failed = 0;
    for (const item of items) {
      try {
        await this.queue(item, ytd.get(item.employeeId), actor);
        queued += 1;
      } catch (err) {
        if (err instanceof UnprocessableEntityException) {
          noEmail += 1;
        } else if (
          err instanceof BadRequestException &&
          item.payrollRun.status !== 'PAID'
        ) {
          // The whole run is not paid — nothing was sent.
          throw err;
        } else {
          failed += 1;
          this.logger.error(
            `Payslip ${item.id} was not shared: ${
              err instanceof HttpException ? err.message : String(err)
            }`,
          );
        }
      }
    }
    return { queued, noEmail, failed };
  }

  /** Year-to-date figures per employee, from approved and paid runs up to this item's month. */
  private async ytdByEmployee(
    tenantId: string,
    employeeIds: string[],
    ref: { payrollRun: { year: number; month: number } },
  ): Promise<Map<string, PayslipYTD>> {
    const rows = await this.prisma.payrollItem.findMany({
      where: {
        tenantId,
        employeeId: { in: [...new Set(employeeIds)] },
        payrollRun: {
          year: ref.payrollRun.year,
          month: { lte: ref.payrollRun.month },
          status: { in: ['APPROVED', 'PAID'] },
        },
      },
      select: {
        employeeId: true,
        grossSalary: true,
        employeeSSNIT: true,
        payeTax: true,
        netSalary: true,
      },
    });
    const totals = new Map<string, PayslipYTD>();
    for (const row of rows) {
      const t = totals.get(row.employeeId) ?? {
        grossEarnings: 0,
        ssnitContribution: 0,
        payeTax: 0,
        netPay: 0,
      };
      t.grossEarnings += Number(row.grossSalary);
      t.ssnitContribution += Number(row.employeeSSNIT);
      t.payeTax += Number(row.payeTax);
      t.netPay += Number(row.netSalary);
      totals.set(row.employeeId, t);
    }
    return totals;
  }

  private async queue(
    item: LoadedItem,
    ytd: PayslipYTD | undefined,
    actor: RequestUser,
  ) {
    if (item.payrollRun.status !== 'PAID') {
      throw new BadRequestException(
        'Payslips can only be shared once the payroll is paid',
      );
    }
    const to = item.employee.email?.trim();
    if (!to) {
      throw new UnprocessableEntityException(
        'This employee has no email address on record',
      );
    }

    const periodLabel = new Date(
      item.payrollRun.year,
      item.payrollRun.month - 1,
    ).toLocaleString('en-GB', { month: 'long', year: 'numeric' });
    const fileLabel = periodLabel.replace(' ', '-');
    const profile = this.profile(item);

    const doc = buildPayslipDoc(
      { jsPDF, autoTable },
      this.payslipItem(item),
      fileLabel,
      { name: actor.tenantName },
      profile,
      ytd,
    );
    const pdfBase64 = Buffer.from(doc.output('arraybuffer')).toString('base64');

    await this.rabbitmq.notificationPayslipShare({
      tenantId: item.tenantId,
      payrollItemId: item.id,
      to,
      firstName: item.employee.firstName,
      companyName: actor.tenantName,
      periodLabel,
      fileName: `${payslipFileName(profile, fileLabel)}.pdf`,
      pdfBase64,
    });
  }

  /**
   * The employee's details for the payslip. The payslip travels by email, so account, tax and
   * social security numbers show their last four characters only.
   */
  private profile(item: LoadedItem): PayslipEmployeeInfo {
    const e = item.employee;
    const masked = (value: string | null) => {
      const plain = this.encryption.decrypt(value) as string | null;
      return plain ? (this.encryption.mask(plain) ?? undefined) : undefined;
    };
    return {
      firstName: e.firstName,
      lastName: e.lastName,
      employeeNumber: e.employeeNumber,
      jobTitle: e.jobTitle,
      department: e.department?.name,
      tinNumber: masked(e.tinNumber),
      ssnit: masked(e.ssnit),
      branchName: e.branch?.name,
      branchAddress: e.branch?.address ?? undefined,
      branchCity: e.branch?.city ?? undefined,
      branchRegion: e.branch?.region ?? undefined,
      branchCountry: e.branch?.country ?? undefined,
      bankName:
        (this.encryption.decrypt(e.bankName) as string | null) ?? undefined,
      bankBranch: e.bankBranch ?? undefined,
      bankAccountNumber: masked(e.bankAccountNumber),
    };
  }

  private payslipItem(item: LoadedItem): PayslipItem {
    const s = (v: Money | null | undefined) => (v == null ? '0' : v.toString());
    return {
      id: item.id,
      basicSalary: s(item.basicSalary),
      commissionAmount: s(item.commissionAmount),
      transportAmount: s(item.transportAmount),
      totalAllowances: s(item.totalAllowances),
      otherDeductions: s(item.otherDeductions),
      overtimePay: s(item.overtimePay),
      bonus: s(item.bonus),
      thirteenthMonth: s(item.thirteenthMonth),
      grossSalary: s(item.grossSalary),
      employeeSSNIT: s(item.employeeSSNIT),
      tier3Employee: s(item.tier3Employee),
      payeTax: s(item.payeTax),
      totalDeductions: s(item.totalDeductions),
      netSalary: s(item.netSalary),
      compensationTypeSnapshot: item.compensationTypeSnapshot ?? undefined,
      taxPolicySnapshot: item.taxPolicySnapshot ?? undefined,
      allowanceItems: item.allowanceItems.map((a) => ({
        name: a.name,
        amount: s(a.amount),
      })),
      deductionItems: item.deductionItems.map((d) => ({
        name: d.name,
        amount: s(d.amount),
      })),
      payrollRun: {
        month: item.payrollRun.month,
        year: item.payrollRun.year,
        paidAt: item.payrollRun.paidAt?.toISOString() ?? null,
        payrollCountry: item.payrollRun.payrollCountry,
        payrollCurrency: item.payrollRun.payrollCurrency,
      },
    };
  }
}

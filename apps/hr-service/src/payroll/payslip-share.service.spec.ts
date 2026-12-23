import { Test } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { PayslipShareService } from './payslip-share.service';
import { PrismaService } from '../prisma/prisma.service';
import { RabbitMQPublisher } from '../messaging/rabbitmq.publisher';
import { FieldEncryptionService } from '../crypto/field-encryption.service';

const actor = { tenantName: 'Acme Ltd' } as never;

function makeItem(
  over: Record<string, unknown> = {},
  employee: Record<string, unknown> = {},
) {
  return {
    id: 'item-1',
    tenantId: 'tenant-1',
    employeeId: 'emp-1',
    basicSalary: '5000',
    commissionAmount: '0',
    transportAmount: '0',
    totalAllowances: '300',
    otherDeductions: '0',
    overtimePay: '0',
    bonus: '0',
    thirteenthMonth: '0',
    grossSalary: '5300',
    employeeSSNIT: '275',
    tier3Employee: '0',
    payeTax: '600',
    totalDeductions: '875',
    netSalary: '4425',
    compensationTypeSnapshot: 'SALARY',
    taxPolicySnapshot: null,
    allowanceItems: [{ name: 'Housing', amount: '300' }],
    deductionItems: [],
    payrollRun: {
      status: 'PAID',
      month: 3,
      year: 2026,
      paidAt: new Date('2026-03-31T00:00:00Z'),
      payrollCountry: 'GH',
      payrollCurrency: 'GHS',
    },
    employee: {
      firstName: 'Ama',
      lastName: 'Mensah',
      email: 'ama@example.com',
      employeeNumber: 'E-001',
      jobTitle: 'Accountant',
      department: { name: 'Finance' },
      branch: null,
      tinNumber: null,
      ssnit: 'enc:SSNIT12345',
      bankName: 'enc:GCB',
      bankBranch: null,
      bankAccountNumber: 'enc:0123456789',
      ...employee,
    },
    ...over,
  };
}

describe('PayslipShareService', () => {
  let service: PayslipShareService;
  const prisma = {
    payrollItem: { findFirst: jest.fn(), findMany: jest.fn() },
    payrollRun: { findFirst: jest.fn() },
  };
  const rabbitmq = { notificationPayslipShare: jest.fn() };
  const encryption = {
    decrypt: jest.fn((v: string | null) => (v ? v.replace('enc:', '') : null)),
    mask: jest.fn((v: string) => `****${v.slice(-4)}`),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma.payrollItem.findMany.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        PayslipShareService,
        { provide: PrismaService, useValue: prisma },
        { provide: RabbitMQPublisher, useValue: rabbitmq },
        { provide: FieldEncryptionService, useValue: encryption },
      ],
    }).compile();
    service = module.get(PayslipShareService);
  });

  it('builds a PDF on the server and queues it for the address on record', async () => {
    prisma.payrollItem.findFirst.mockResolvedValue(makeItem());

    await expect(
      service.shareItem('tenant-1', 'item-1', actor),
    ).resolves.toEqual({
      queued: true,
    });

    expect(prisma.payrollItem.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'item-1', tenantId: 'tenant-1' },
      }),
    );
    const event = rabbitmq.notificationPayslipShare.mock.calls[0][0];
    expect(event).toMatchObject({
      to: 'ama@example.com',
      companyName: 'Acme Ltd',
      periodLabel: 'March 2026',
      fileName: 'payslip-Ama-Mensah-March-2026.pdf',
    });
    expect(
      Buffer.from(event.pdfBase64, 'base64').subarray(0, 5).toString(),
    ).toBe('%PDF-');
  });

  it('masks account, tax and social security numbers in the emailed PDF', async () => {
    prisma.payrollItem.findFirst.mockResolvedValue(makeItem());
    await service.shareItem('tenant-1', 'item-1', actor);
    expect(encryption.mask).toHaveBeenCalledWith('0123456789');
    expect(encryption.mask).toHaveBeenCalledWith('SSNIT12345');
  });

  it('rejects a payslip from a run that is not paid', async () => {
    prisma.payrollItem.findFirst.mockResolvedValue(
      makeItem({
        payrollRun: { status: 'APPROVED', month: 3, year: 2026, paidAt: null },
      }),
    );
    await expect(
      service.shareItem('tenant-1', 'item-1', actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rabbitmq.notificationPayslipShare).not.toHaveBeenCalled();
  });

  it('rejects an employee with no email address', async () => {
    prisma.payrollItem.findFirst.mockResolvedValue(
      makeItem({}, { email: null }),
    );
    await expect(
      service.shareItem('tenant-1', 'item-1', actor),
    ).rejects.toThrow('no email');
    expect(rabbitmq.notificationPayslipShare).not.toHaveBeenCalled();
  });

  it('does not find another tenant’s payslip', async () => {
    prisma.payrollItem.findFirst.mockResolvedValue(null);
    await expect(service.shareItem('other', 'item-1', actor)).rejects.toThrow(
      'not found',
    );
  });

  it('shares a whole run and reports who was skipped', async () => {
    prisma.payrollRun.findFirst.mockResolvedValue({ id: 'run-1' });
    prisma.payrollItem.findMany
      .mockResolvedValueOnce([
        makeItem({ id: 'a', employeeId: 'e1' }),
        makeItem({ id: 'b', employeeId: 'e2' }, { email: null }),
      ])
      .mockResolvedValueOnce([
        {
          employeeId: 'e1',
          grossSalary: '5300',
          employeeSSNIT: '275',
          payeTax: '600',
          netSalary: '4425',
        },
      ]);

    await expect(service.shareRun('tenant-1', 'run-1', actor)).resolves.toEqual(
      {
        queued: 1,
        noEmail: 1,
        failed: 0,
      },
    );
    expect(rabbitmq.notificationPayslipShare).toHaveBeenCalledTimes(1);
  });

  it('refuses a run that is not paid without sending anything', async () => {
    prisma.payrollRun.findFirst.mockResolvedValue({ id: 'run-1' });
    const unpaid = { status: 'APPROVED', month: 3, year: 2026, paidAt: null };
    prisma.payrollItem.findMany.mockResolvedValueOnce([
      makeItem({ payrollRun: unpaid }),
    ]);
    await expect(
      service.shareRun('tenant-1', 'run-1', actor),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(rabbitmq.notificationPayslipShare).not.toHaveBeenCalled();
  });
});

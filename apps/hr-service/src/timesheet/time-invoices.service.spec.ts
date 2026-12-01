/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
import { ForbiddenException } from '@nestjs/common';
import { TimeInvoicesService } from './time-invoices.service';

const user = (permissions: string[] = ['timesheet.finances:CREATE']) =>
  ({
    id: 'u1',
    tenantId: 't1',
    role: 'EMPLOYEE',
    permissions,
  }) as any;

const dto = {
  submissionId: '11111111-1111-4111-8111-111111111111',
  number: 'INV-0001',
  clientId: 'c1',
  issueDate: '2026-03-01',
  dueDate: '2026-03-31',
  entityTypeId: '22222222-2222-4222-8222-222222222222',
  transactionTypeId: '33333333-3333-4333-8333-333333333333',
  lines: [{ programmeId: 'p1', amount: 150 }],
};

const day = new Date('2026-03-01T00:00:00.000Z');
const row = (data: Record<string, any>) => ({
  state: null,
  transactionId: null,
  createdAt: day,
  ...data,
  lines: data.lines?.create ?? data.lines ?? [],
});

describe('TimeInvoicesService', () => {
  let prisma: any;
  let accounting: any;
  let service: TimeInvoicesService;

  beforeEach(() => {
    let saved: any = null;
    prisma = {
      projectClient: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'c1',
          name: 'Dell',
          accountingEntityId: null,
        }),
        updateMany: jest.fn(),
      },
      timeProgramme: {
        findMany: jest
          .fn()
          .mockResolvedValue([
            { id: 'p1', name: 'Outreach', clientName: 'Dell' },
          ]),
      },
      timeInvoice: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(({ data }) => (saved = row(data))),
        update: jest.fn(({ data }) => ({ ...saved, ...data })),
        deleteMany: jest.fn(),
      },
    };
    accounting = {
      isConfigured: jest.fn().mockReturnValue(true),
      getOptions: jest.fn().mockResolvedValue({ baseCurrency: 'GHS' }),
      createTransaction: jest.fn().mockResolvedValue({
        entityId: 'e1',
        entityTypeId: 'et1',
        transactionId: 'txn-1',
        state: 'DRAFT',
      }),
    };
    service = new TimeInvoicesService(prisma, accounting);
  });

  it('sends the total to Accounting and keeps the lines', async () => {
    const invoice = await service.raise('t1', user(), dto);
    expect(accounting.createTransaction.mock.calls[0][0]).toMatchObject({
      externalRef: 'c1',
      amount: 150,
      description: 'INV-0001: Outreach',
    });
    expect(invoice).toMatchObject({ state: 'DRAFT', currency: 'GHS' });
  });

  it('frees the number when Accounting refuses the invoice', async () => {
    accounting.createTransaction.mockRejectedValue(new Error('refused'));
    await expect(service.raise('t1', user(), dto)).rejects.toThrow('refused');
    expect(prisma.timeInvoice.deleteMany).toHaveBeenCalled();
  });

  it('refuses a line for another client’s project', async () => {
    prisma.timeProgramme.findMany.mockResolvedValue([]);
    await expect(service.raise('t1', user(), dto)).rejects.toThrow(
      'client’s projects',
    );
    expect(accounting.createTransaction).not.toHaveBeenCalled();
  });

  it('refuses a number already used', async () => {
    prisma.timeInvoice.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'other' });
    await expect(service.raise('t1', user(), dto)).rejects.toThrow(
      'already used',
    );
  });

  it('needs the permission to raise', async () => {
    await expect(
      service.raise('t1', user(['timesheet.finances:VIEW']), dto),
    ).rejects.toThrow(ForbiddenException);
  });

  it('holds a marketing client’s invoice without sending it', async () => {
    await service.reserve('t1', user(), { ...dto, currency: 'GHS' });
    expect(prisma.timeInvoice.create.mock.calls[0][0].data.clientSource).toBe(
      'MARKETING',
    );
    expect(accounting.createTransaction).not.toHaveBeenCalled();
  });
});

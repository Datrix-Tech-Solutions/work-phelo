import { InternalServiceClient } from '@work-phelo/internal-auth';
import { TaxRemindersService } from './tax-reminders.service';

const tax = {
  taxTypeId: 'tax-1',
  code: 'VAT',
  name: 'Value Added Tax',
  periodStart: '2026-09-01',
  periodEnd: '2026-09-30',
  dueDate: '2026-10-15',
  daysUntil: 0,
  amountOutstanding: '3000.00',
  currency: 'GHS',
};

function build(due: unknown[]) {
  const prisma = {
    taxType: { findMany: jest.fn().mockResolvedValue([{ tenantId: 't1' }]) },
  };
  const obligations = { listObligations: jest.fn().mockResolvedValue(due) };
  return new TaxRemindersService(prisma as never, obligations as never);
}

describe('TaxRemindersService', () => {
  afterEach(() => jest.restoreAllMocks());

  it('tells the people who can pay about what is due', async () => {
    jest.spyOn(InternalServiceClient.prototype, 'get').mockResolvedValue({
      tenantName: 'Acme',
      tenantSlug: 'acme',
      recipients: [{ userId: 'u1', email: 'a@x.test', firstName: 'Ama' }],
    });
    const post = jest
      .spyOn(InternalServiceClient.prototype, 'post')
      .mockResolvedValue({});

    await build([tax]).sendDue();

    const [path, options] = post.mock.calls[0];
    expect(path).toBe('/api/internal/tax-reminders');
    expect(options?.body).toMatchObject({
      tenantId: 't1',
      taxes: [{ dueToday: true }],
    });
  });

  it('asks nobody when nothing is due', async () => {
    const get = jest.spyOn(InternalServiceClient.prototype, 'get');
    await build([]).sendDue();
    expect(get).not.toHaveBeenCalled();
  });
});

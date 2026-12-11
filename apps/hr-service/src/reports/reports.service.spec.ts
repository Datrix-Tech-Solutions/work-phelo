import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { ReportsService } from './reports.service';

const user = {
  id: 'me',
  tenantId: 'tenant-a',
  role: 'EMPLOYEE',
  permissions: ['hr.reports:VIEW'],
  firstName: 'Ama',
} as unknown as RequestUser;

const setup = () => {
  const create = jest.fn((query: { data: unknown }) =>
    Promise.resolve(query.data),
  );
  const prisma = {
    savedReport: { create, findFirst: () => Promise.resolve(null) },
  } as unknown as PrismaService;
  return { service: new ReportsService(prisma), create };
};

const save = (service: ReportsService, dataset: string) =>
  service.createSaved(user, {
    name: 'Mixed',
    type: 'CHART',
    blocks: [{ dataset, chartType: 'BAR' }],
  });

describe('saving reports from other modules', () => {
  it('keeps a marketing block as it is, under the asking tenant', async () => {
    const { service, create } = setup();

    await save(service, 'marketing.prospects');

    expect(create.mock.calls[0][0].data).toMatchObject({
      tenantId: 'tenant-a',
      definition: { blocks: [{ dataset: 'marketing.prospects' }] },
    });
  });

  it.each(['nonsense', 'leave'])('still checks the %s dataset', async (key) => {
    const { service, create } = setup();

    await expect(save(service, key)).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});

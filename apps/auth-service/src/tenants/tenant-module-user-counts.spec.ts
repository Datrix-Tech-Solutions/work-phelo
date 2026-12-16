import { NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TenantConfigService } from './tenant-config.service';

describe('TenantConfigService.getModuleUserCounts', () => {
  type CountArgs = { where: Record<string, unknown> };
  const findUnique = jest.fn();
  const count = jest.fn<Promise<number>, [CountArgs]>();
  const service = new TenantConfigService({
    tenant: { findUnique },
    user: { count },
  } as unknown as PrismaService);

  beforeEach(() => jest.resetAllMocks());

  it('counts every user for HR and only permission holders elsewhere', async () => {
    findUnique.mockResolvedValue({ id: 't1' });
    count
      .mockResolvedValueOnce(9)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(0);

    await expect(service.getModuleUserCounts('t1')).resolves.toEqual({
      hr: 9,
      accounting: 3,
      marketing: 2,
      operations: 0,
    });

    const wheres = count.mock.calls.map(([args]) => args.where);
    for (const where of wheres) {
      expect(where).toMatchObject({
        tenantId: 't1',
        status: { in: ['ACTIVE', 'PENDING_VERIFICATION'] },
      });
    }
    expect(wheres[0]).not.toHaveProperty('OR');
    expect(JSON.stringify(wheres[1])).toContain('"module":"ACCOUNTING"');
  });

  it('rejects an unknown company', async () => {
    findUnique.mockResolvedValue(null);
    await expect(service.getModuleUserCounts('nope')).rejects.toThrow(
      NotFoundException,
    );
    expect(count).not.toHaveBeenCalled();
  });
});

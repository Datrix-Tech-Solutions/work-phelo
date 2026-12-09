import { BadRequestException, NotFoundException } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { FleetServiceRecordsService } from './fleet-service-records.service';

const TENANT = '11111111-1111-4111-8111-111111111111';
const ASSET = '22222222-2222-4222-8222-222222222222';
const user = { id: 'user-1', tenantId: TENANT } as RequestUser;

/** The first argument a mock was called with, typed so assertions stay lint-clean. */
const firstArg = <T>(fn: jest.Mock): T => (fn.mock.calls as [T][])[0][0];

describe('FleetServiceRecordsService', () => {
  const prisma = {
    marketingFleetServiceRecord: {
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      deleteMany: jest.fn(),
      groupBy: jest.fn(),
      aggregate: jest.fn(),
    },
    marketingFleetVehicle: { findUnique: jest.fn() },
  };
  const hr = { getVehicle: jest.fn() };
  const service = new FleetServiceRecordsService(prisma as never, hr as never);

  beforeEach(() => {
    jest.resetAllMocks();
    hr.getVehicle.mockResolvedValue({ id: ASSET });
    prisma.marketingFleetServiceRecord.groupBy.mockResolvedValue([
      { kind: 'REPAIR', _count: { _all: 2 }, _sum: { cost: '150.50' } },
      { kind: 'MAINTENANCE', _count: { _all: 1 }, _sum: { cost: '99.5' } },
    ]);
    prisma.marketingFleetServiceRecord.aggregate.mockResolvedValue({
      _max: { serviceDate: null },
    });
    prisma.marketingFleetVehicle.findUnique.mockResolvedValue(null);
  });

  it('creates a record scoped to the session tenant and returns the new totals', async () => {
    prisma.marketingFleetServiceRecord.create.mockResolvedValue({
      id: 'r1',
      kind: 'REPAIR',
      serviceDate: new Date('2026-12-01T00:00:00.000Z'),
      cost: '120.25',
      description: null,
      vendor: null,
      odometer: null,
      createdAt: new Date(),
    });

    const result = await service.create(user, ASSET, {
      kind: 'REPAIR',
      serviceDate: '2026-12-01',
      cost: 120.25,
    });

    expect(hr.getVehicle).toHaveBeenCalledWith(TENANT, ASSET);
    expect(
      firstArg<{ data: object }>(prisma.marketingFleetServiceRecord.create)
        .data,
    ).toMatchObject({
      tenantId: TENANT,
      assetId: ASSET,
      createdByUserId: 'user-1',
      cost: 120.25,
    });
    expect(result.record).toMatchObject({
      cost: 120.25,
      serviceDate: '2026-12-01',
    });
    expect(result.summary).toMatchObject({
      repairCount: 2,
      repairCost: 150.5,
      maintenanceCount: 1,
      maintenanceCost: 99.5,
      totalCost: 250,
    });
  });

  it('rejects a service date in the future and saves nothing', async () => {
    await expect(
      service.create(user, ASSET, {
        kind: 'MAINTENANCE',
        serviceDate: '2999-01-01',
        cost: 10,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.marketingFleetServiceRecord.create).not.toHaveBeenCalled();
  });

  it("does not touch records when HR says the vehicle is not this tenant's", async () => {
    hr.getVehicle.mockRejectedValue(new NotFoundException());
    await expect(service.list(user, ASSET)).rejects.toBeDefined();
    expect(prisma.marketingFleetServiceRecord.findMany).not.toHaveBeenCalled();
  });

  it('deletes only within the tenant and vehicle, and 404s when nothing matched', async () => {
    prisma.marketingFleetServiceRecord.deleteMany.mockResolvedValue({
      count: 0,
    });

    await expect(service.remove(user, ASSET, 'r1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.marketingFleetServiceRecord.deleteMany).toHaveBeenCalledWith({
      where: { id: 'r1', tenantId: TENANT, assetId: ASSET },
    });
  });

  it('reports the schedule from the latest maintenance service', async () => {
    prisma.marketingFleetVehicle.findUnique.mockResolvedValue({
      maintenanceIntervalValue: 6,
      maintenanceIntervalUnit: 'MONTHS',
    });
    prisma.marketingFleetServiceRecord.aggregate.mockResolvedValue({
      _max: { serviceDate: new Date('2020-01-01T00:00:00.000Z') },
    });
    prisma.marketingFleetServiceRecord.findMany.mockResolvedValue([]);
    prisma.marketingFleetServiceRecord.count.mockResolvedValue(0);

    const { summary } = await service.list(user, ASSET);

    expect(summary.schedule).toMatchObject({
      intervalValue: 6,
      intervalUnit: 'MONTHS',
      nextDueDate: '2020-07-01',
      state: 'OVERDUE',
    });
    expect(
      firstArg<{ where: object }>(prisma.marketingFleetServiceRecord.aggregate)
        .where,
    ).toMatchObject({ kind: 'MAINTENANCE', tenantId: TENANT });
  });
});

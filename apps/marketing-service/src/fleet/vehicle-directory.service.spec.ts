import {
  VehicleDirectory,
  registrationOf,
  viewOf,
} from './vehicle-directory.service';

const TENANT = '11111111-1111-4111-8111-111111111111';

describe('VehicleDirectory', () => {
  const prisma = { marketingFleetVehicle: { findMany: jest.fn() } };
  const hr = { listVehicles: jest.fn() };
  const directory = new VehicleDirectory(prisma as never, hr as never);

  beforeEach(() => {
    jest.resetAllMocks();
    prisma.marketingFleetVehicle.findMany.mockResolvedValue([]);
  });

  it('looks every vehicle up with one HR call, ignoring blanks and duplicates', async () => {
    hr.listVehicles.mockResolvedValue([]);

    await directory.describe(TENANT, ['a', 'b', 'a', null, undefined]);

    expect(hr.listVehicles).toHaveBeenCalledTimes(1);
    expect(hr.listVehicles).toHaveBeenCalledWith(TENANT, { ids: ['a', 'b'] });
  });

  it('does not call HR when there is nothing to look up', async () => {
    expect((await directory.describe(TENANT, [null])).size).toBe(0);
    expect(hr.listVehicles).not.toHaveBeenCalled();
  });

  it('names a vehicle "Make Model" and reads the plate from the HR asset', async () => {
    hr.listVehicles.mockResolvedValue([
      {
        id: 'a',
        name: 'Hilux',
        assetNumber: 'VEH-0001',
        serialNumber: ' GR 1234-24 ',
      },
      { id: 'b', name: 'Old van', assetNumber: 'VEH-0002', serialNumber: null },
    ]);
    prisma.marketingFleetVehicle.findMany.mockResolvedValue([
      { assetId: 'a', make: 'Toyota', model: 'Hilux' },
    ]);

    const result = await directory.describe(TENANT, ['a', 'b']);

    expect(result.get('a')).toEqual({
      assetId: 'a',
      name: 'Toyota Hilux',
      assetNumber: 'VEH-0001',
      registrationNumber: 'GR 1234-24',
    });
    expect(result.get('b')).toMatchObject({
      name: 'Old van',
      registrationNumber: null,
    });
  });

  it('scopes the fleet-details lookup to the tenant', async () => {
    hr.listVehicles.mockResolvedValue([]);

    await directory.describe(TENANT, ['a']);

    expect(prisma.marketingFleetVehicle.findMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT, assetId: { in: ['a'] } },
      select: { assetId: true, make: true, model: true },
    });
  });

  it('returns nothing instead of failing when HR is down', async () => {
    hr.listVehicles.mockRejectedValue(new Error('HR down'));

    expect((await directory.describe(TENANT, ['a'])).size).toBe(0);
  });
});

describe('viewOf', () => {
  const snapshot = { assetId: 'a', name: 'Old name', assetNumber: 'VEH-0001' };

  it('prefers the live details', () => {
    expect(
      viewOf(snapshot, {
        assetId: 'a',
        name: 'Toyota Hilux',
        assetNumber: 'VEH-0001',
        registrationNumber: 'GR 1234-24',
      }),
    ).toEqual({
      assetId: 'a',
      name: 'Toyota Hilux',
      assetNumber: 'VEH-0001',
      registrationNumber: 'GR 1234-24',
    });
  });

  it('falls back to the snapshot, with no registration number', () => {
    expect(viewOf(snapshot, undefined)).toEqual({
      ...snapshot,
      registrationNumber: null,
    });
  });
});

describe('registrationOf', () => {
  it('trims and treats blank as none', () => {
    expect(registrationOf({ serialNumber: '  ' })).toBeNull();
    expect(registrationOf({ serialNumber: ' GR 1 ' })).toBe('GR 1');
    expect(registrationOf({})).toBeNull();
  });
});

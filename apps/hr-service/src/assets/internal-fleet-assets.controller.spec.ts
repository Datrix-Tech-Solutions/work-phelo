import { InternalFleetAssetsController } from './internal-fleet-assets.controller';

const TENANT = '11111111-1111-4111-8111-111111111111';
const ID = '22222222-2222-4222-8222-222222222222';

describe('InternalFleetAssetsController.update', () => {
  const assets = { findVehicleById: jest.fn(), update: jest.fn() };
  const controller = new InternalFleetAssetsController(assets as never);

  beforeEach(() => {
    jest.resetAllMocks();
    assets.findVehicleById.mockResolvedValue({ id: ID });
    assets.update.mockResolvedValue({ id: ID });
  });

  it('passes the registration number through, and an empty string to clear it', async () => {
    await controller.update(ID, {
      tenantId: TENANT,
      serialNumber: 'GR 1234-24',
    });
    await controller.update(ID, { tenantId: TENANT, serialNumber: '' });

    expect(assets.update).toHaveBeenNthCalledWith(1, TENANT, ID, {
      serialNumber: 'GR 1234-24',
    });
    expect(assets.update).toHaveBeenNthCalledWith(2, TENANT, ID, {
      serialNumber: '',
    });
  });

  it('leaves the registration number alone when it is not sent', async () => {
    await controller.update(ID, { tenantId: TENANT, name: 'Hilux' });

    expect(assets.update).toHaveBeenCalledWith(TENANT, ID, { name: 'Hilux' });
  });

  it('checks the vehicle belongs to the tenant before changing it', async () => {
    assets.findVehicleById.mockRejectedValue(new Error('Vehicle not found'));

    await expect(
      controller.update(ID, { tenantId: TENANT, serialNumber: 'X' }),
    ).rejects.toThrow('Vehicle not found');
    expect(assets.update).not.toHaveBeenCalled();
  });
});

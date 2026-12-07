import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { AuthDirectoryClient } from './auth-directory.client';
import { WarehouseStaffService } from './warehouse-staff.service';

const person = (id: string) => ({
  id,
  firstName: id,
  lastName: 'User',
  email: `${id}@example.com`,
  status: 'ACTIVE',
});

const user = (id: string, permissions: string[] = [], role = 'EMPLOYEE') =>
  ({ id, tenantId: 'tenant', role, permissions }) as unknown as RequestUser;

function setup(managerUserId: string | null = 'manager') {
  const prisma = {
    stockLocation: {
      findFirst: jest.fn().mockResolvedValue({ id: 'warehouse', managerUserId }),
      findMany: jest.fn().mockResolvedValue([]),
      update: jest.fn(),
    },
    stockLocationStaff: {
      findMany: jest.fn().mockResolvedValue([]),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
  };
  const directory = {
    inventoryUsers: jest.fn().mockResolvedValue([person('manager'), person('clerk')]),
    names: jest.fn().mockResolvedValue([]),
  };
  const service = new WarehouseStaffService(
    prisma as unknown as PrismaService,
    directory as unknown as AuthDirectoryClient,
  );
  return { service, prisma };
}

describe('WarehouseStaffService', () => {
  it.each([
    ['the warehouse manager', user('manager')],
    ['an inventory admin', user('boss', ['operations.inventory.admin:VIEW'])],
    ['a company admin', user('owner', [], 'TENANT_ADMIN')],
  ])('lets %s add staff', async (_label, actor) => {
    const { service, prisma } = setup();
    await service.addStaff(actor, 'warehouse', ['clerk']);
    expect(prisma.stockLocationStaff.createMany).toHaveBeenCalledWith({
      data: [{ tenantId: 'tenant', locationId: 'warehouse', userId: 'clerk' }],
      skipDuplicates: true,
    });
  });

  it('refuses anyone else, even with warehouse edit permission', async () => {
    const { service, prisma } = setup();
    const actor = user('clerk', ['operations.inventory.locations:EDIT']);
    await expect(service.addStaff(actor, 'warehouse', ['clerk'])).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.removeStaff(actor, 'warehouse', 'clerk')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.stockLocationStaff.createMany).not.toHaveBeenCalled();
    expect(prisma.stockLocationStaff.deleteMany).not.toHaveBeenCalled();
  });

  it('does not let a manager choose the manager', async () => {
    const { service, prisma } = setup();
    await expect(service.setManager(user('manager'), 'warehouse', 'clerk')).rejects.toThrow(
      ForbiddenException,
    );
    expect(prisma.stockLocation.update).not.toHaveBeenCalled();
  });

  it('assigns only users with inventory permissions', async () => {
    const { service, prisma } = setup();
    await expect(service.addStaff(user('manager'), 'warehouse', ['stranger'])).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.stockLocationStaff.createMany).not.toHaveBeenCalled();
  });
});

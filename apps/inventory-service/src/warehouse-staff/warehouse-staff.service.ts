import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { isInventoryAdmin } from '../warehouse-access/warehouse-access';
import { AuthDirectoryClient } from './auth-directory.client';

// The internal names lookup takes a bounded list of ids.
const NAME_BATCH = 100;

@Injectable()
export class WarehouseStaffService {
  private readonly logger = new Logger(WarehouseStaffService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly directory: AuthDirectoryClient,
  ) {}

  /** The signed-in user's own warehouses, which the screens use to offer only what will work. */
  async access(user: RequestUser) {
    const [managed, staffed] = await Promise.all([
      this.prisma.stockLocation.findMany({
        where: { tenantId: user.tenantId, managerUserId: user.id },
        select: { id: true },
      }),
      this.prisma.stockLocationStaff.findMany({
        where: { tenantId: user.tenantId, userId: user.id },
        select: { locationId: true },
      }),
    ]);
    const managedLocationIds = managed.map((l) => l.id);
    return {
      isAdmin: isInventoryAdmin(user),
      managedLocationIds,
      assignedLocationIds: [
        ...new Set([...managedLocationIds, ...staffed.map((row) => row.locationId)]),
      ],
    };
  }

  async candidates(user: RequestUser) {
    const { isAdmin, managedLocationIds } = await this.access(user);
    if (!isAdmin && !managedLocationIds.length) this.deny();
    return this.inventoryUsers(user.tenantId);
  }

  async list(user: RequestUser, locationId: string) {
    const location = await this.location(user.tenantId, locationId);
    const canAssign = isInventoryAdmin(user) || location.managerUserId === user.id;
    if (!canAssign && !(await this.canViewStaff(user, locationId))) this.deny();

    const rows = await this.prisma.stockLocationStaff.findMany({
      where: { tenantId: user.tenantId, locationId },
      orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
    });
    const people = await this.describe(user.tenantId, [
      ...(location.managerUserId ? [location.managerUserId] : []),
      ...rows.map((row) => row.userId),
    ]);
    return {
      manager: location.managerUserId ? people(location.managerUserId) : null,
      staff: rows.map((row) => people(row.userId)),
      canAssign,
      canSetManager: isInventoryAdmin(user),
    };
  }

  async addStaff(user: RequestUser, locationId: string, userIds: string[]) {
    await this.assertCanAssign(user, locationId);
    await this.assertInventoryUsers(user.tenantId, userIds);
    await this.prisma.stockLocationStaff.createMany({
      data: userIds.map((userId) => ({ tenantId: user.tenantId, locationId, userId })),
      skipDuplicates: true,
    });
    return this.list(user, locationId);
  }

  async removeStaff(user: RequestUser, locationId: string, userId: string) {
    await this.assertCanAssign(user, locationId);
    await this.prisma.stockLocationStaff.deleteMany({
      where: { tenantId: user.tenantId, locationId, userId },
    });
  }

  /** Being manager carries powers over the warehouse, so only admins choose one. */
  async setManager(user: RequestUser, locationId: string, managerUserId: string | null) {
    if (!isInventoryAdmin(user)) this.deny();
    await this.location(user.tenantId, locationId);
    if (managerUserId) await this.assertInventoryUsers(user.tenantId, [managerUserId]);
    await this.prisma.stockLocation.update({
      where: { tenantId_id: { tenantId: user.tenantId, id: locationId } },
      data: { managerUserId },
    });
    return this.list(user, locationId);
  }

  /** Seeing who works somewhere follows the same warehouse limits as seeing its stock. */
  private async canViewStaff(user: RequestUser, locationId: string) {
    if (!user.permissions.includes('operations.inventory.locations:VIEW')) return false;
    const { assignedLocationIds } = await this.access(user);
    return !assignedLocationIds.length || assignedLocationIds.includes(locationId);
  }

  private deny(): never {
    throw new ForbiddenException(
      "You don't have permission to access this. Contact your administrator.",
    );
  }

  private async location(tenantId: string, id: string) {
    const location = await this.prisma.stockLocation.findFirst({
      where: { tenantId, id },
      select: { id: true, managerUserId: true },
    });
    if (!location) throw new NotFoundException('Inventory record not found');
    return location;
  }

  private async assertCanAssign(user: RequestUser, locationId: string) {
    const location = await this.location(user.tenantId, locationId);
    if (!isInventoryAdmin(user) && location.managerUserId !== user.id) this.deny();
  }

  private async assertInventoryUsers(tenantId: string, userIds: string[]) {
    const allowed = new Set((await this.inventoryUsers(tenantId)).map((u) => u.id));
    if (userIds.some((id) => !allowed.has(id)))
      throw new BadRequestException('Only users with inventory permissions can be assigned.');
  }

  private async inventoryUsers(tenantId: string) {
    try {
      return await this.directory.inventoryUsers(tenantId);
    } catch (error) {
      this.logger.error(`Inventory user lookup failed: ${String(error)}`);
      throw new ServiceUnavailableException('User lookup is unavailable. Try again shortly.');
    }
  }

  /** Looks names up so the list still reads when someone has lost their inventory permissions. */
  private async describe(tenantId: string, userIds: string[]) {
    const ids = [...new Set(userIds)];
    const empty = { firstName: '', lastName: '', email: '', status: '' };
    if (!ids.length) return (id: string) => ({ id, ...empty });

    const current = new Map((await this.inventoryUsers(tenantId)).map((u) => [u.id, u]));
    const missing = ids.filter((id) => !current.has(id));
    const named = new Map<string, { firstName: string; lastName: string }>();
    try {
      for (let i = 0; i < missing.length; i += NAME_BATCH) {
        for (const u of await this.directory.names(tenantId, missing.slice(i, i + NAME_BATCH)))
          named.set(u.id, u);
      }
    } catch (error) {
      this.logger.warn(`User name lookup failed: ${String(error)}`);
    }
    return (id: string) => current.get(id) ?? { ...empty, ...named.get(id), id };
  }
}

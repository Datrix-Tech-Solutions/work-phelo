import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { PrismaService } from '../prisma/prisma.service';
import { isInventoryAdmin, MANAGER_PERMISSIONS, WarehouseAccess } from './warehouse-access';

export type WarehouseRequest = { user: RequestUser; warehouse: WarehouseAccess };

/**
 * Loads the user's warehouses. Runs after JwtAuthGuard and before PermissionsGuard, so a manager
 * passes the route check for what they may do in their own warehouse; each handler then checks
 * which warehouse is involved.
 */
@Injectable()
export class WarehouseAccessGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<WarehouseRequest>();
    const { user } = request;
    const access: WarehouseAccess = {
      admin: isInventoryAdmin(user),
      assigned: new Set(),
      managed: new Set(),
      rolePermissions: new Set(user.permissions),
    };
    if (!access.admin) {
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
      access.managed = new Set(managed.map((row) => row.id));
      access.assigned = new Set([...access.managed, ...staffed.map((row) => row.locationId)]);
      if (access.managed.size)
        request.user = {
          ...user,
          permissions: [...new Set([...user.permissions, ...MANAGER_PERMISSIONS])],
        };
    }
    request.warehouse = access;
    return true;
  }
}

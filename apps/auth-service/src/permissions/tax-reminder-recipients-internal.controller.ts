import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PermissionAction } from './dto/grant-permission.dto';
import { InternalServiceAuthGuard } from '../auth/guards/internal-service-auth.guard';
import { PrismaService } from '../prisma/prisma.service';
import { PermissionsService } from './permissions.service';

@ApiTags('Internal Permissions')
@Controller('internal/tenants/:tenantId/tax-reminder-recipients')
@UseGuards(InternalServiceAuthGuard)
export class TaxReminderRecipientsInternalController {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Who to remind about tax payments, for an internal service',
    description:
      'Service-authenticated. The active users who can record a tax payment, company admins included. Empty when the company is not active or does not use Accounting.',
  })
  async list(@Param('tenantId', ParseUUIDPipe) tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, slug: true, status: true, moduleConfig: true },
    });
    const modules = tenant?.moduleConfig as Record<string, boolean> | undefined;
    if (!tenant || tenant.status !== 'ACTIVE' || !modules?.accounting) {
      return { tenantName: '', tenantSlug: '', recipients: [] };
    }
    const users = await this.permissions.getPermissionRecipients(
      tenantId,
      'accounting.transactions',
      PermissionAction.CREATE,
      { includeTenantAdmins: true },
    );
    return {
      tenantName: tenant.name,
      tenantSlug: tenant.slug,
      recipients: users.map((u) => ({
        userId: u.userId,
        email: u.email,
        firstName: u.firstName,
      })),
    };
  }
}

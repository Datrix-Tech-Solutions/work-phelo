import { Injectable, Logger } from '@nestjs/common';
import { InAppNotificationCreateEvent } from '@work-phelo/types';
import { AuthDirectoryClient } from '../appointments/auth-directory.client';
import { AssigneesService } from '../assignees/assignees.service';
import { MarketingCrmSettingsPermission } from '../crm-settings/crm-settings.permissions';
import { MarketingRabbitPublisher } from '../messaging/rabbitmq.publisher';
import { PrismaService } from '../prisma/prisma.service';

export interface ProspectStageChange {
  tenantId: string;
  prospectId: string;
  companyName: string;
  stageId: string;
  /** Null for a prospect that was only just created. */
  previousStageId: string | null;
  assignedUserId: string | null;
  actorUserId: string;
}

const WON_PROBABILITY = 100;
/** Only used to look tenant admins up: auth resolves recipients by a single permission. */
const [DASHBOARD_RESOURCE, DASHBOARD_ACTION] =
  MarketingCrmSettingsPermission.DASHBOARD_VIEW.split(':');

/**
 * Tells every marketing user when a prospect reaches a 100% pipeline stage. Best-effort: it never
 * fails the request that moved the prospect.
 */
@Injectable()
export class ClientWonNotifier {
  private readonly logger = new Logger(ClientWonNotifier.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly assignees: AssigneesService,
    private readonly directory: AuthDirectoryClient,
    private readonly rabbit: MarketingRabbitPublisher,
  ) {}

  async stageChanged(change: ProspectStageChange): Promise<void> {
    if (change.stageId === change.previousStageId) return;

    try {
      const stages = await this.prisma.marketingPipelineStage.findMany({
        where: {
          tenantId: change.tenantId,
          id: {
            in: [change.stageId, change.previousStageId].filter(
              (id): id is string => !!id,
            ),
          },
        },
        select: { id: true, name: true, probability: true },
      });
      const won = (id: string | null) =>
        stages.find((s) => s.id === id && s.probability >= WON_PROBABILITY);
      const stage = won(change.stageId);
      // Moving between two 100% stages is not a new win.
      if (!stage || won(change.previousStageId)) return;

      const wonByName =
        (await this.assignees.nameFor(
          change.tenantId,
          change.assignedUserId ?? change.actorUserId,
        )) ?? '';
      const recipients = await this.marketingUserIds(change.tenantId);

      await this.rabbit.inAppCreateMany(
        recipients.map((userId) =>
          this.event(change, userId, stage.name, wonByName),
        ),
      );
    } catch (err) {
      this.logger.error(
        'Failed to send client won notification',
        err instanceof Error ? err.stack : JSON.stringify(err),
      );
    }
  }

  /** Active holders of any marketing permission, plus tenant admins. */
  private async marketingUserIds(tenantId: string): Promise<string[]> {
    const [moduleUsers, dashboardUsers] = await Promise.all([
      this.directory.moduleUsers(tenantId),
      this.rabbit.resolvePermissionRecipients({
        tenantId,
        resource: DASHBOARD_RESOURCE,
        action: DASHBOARD_ACTION,
        includeTenantAdmins: true,
        activeOnly: true,
      }),
    ]);
    return [
      ...new Set([
        ...moduleUsers.filter((u) => u.status === 'ACTIVE').map((u) => u.id),
        ...dashboardUsers
          .filter((u) => u.role === 'TENANT_ADMIN')
          .map((u) => u.userId),
      ]),
    ];
  }

  private event(
    change: ProspectStageChange,
    recipientUserId: string,
    stageName: string,
    wonByName: string,
  ): InAppNotificationCreateEvent {
    return {
      // One announcement per prospect and person, even if it leaves the stage and comes back.
      eventId: `client-won:${change.prospectId}:${recipientUserId}`,
      tenantId: change.tenantId,
      recipientUserId,
      type: 'MARKETING_CLIENT_WON',
      title: `Client won: ${change.companyName}`,
      message: `${change.companyName}: ${stageName}${wonByName ? `, by ${wonByName}` : ''}`,
      link: '/marketing/dashboard',
      metadata: { companyName: change.companyName, stageName, wonByName },
      entityType: 'prospect',
      entityId: change.prospectId,
      sourceService: 'marketing-service',
    };
  }
}

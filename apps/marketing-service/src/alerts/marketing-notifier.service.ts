import { Injectable, Logger } from '@nestjs/common';
import { InAppNotificationCreateEvent } from '@work-phelo/types';
import { MarketingRabbitPublisher } from '../messaging/rabbitmq.publisher';

export interface Alert {
  tenantId: string;
  /** Stable for what is being announced; the recipient is added to make the event id. */
  key: string;
  type: string;
  title: string;
  message: string;
  link: string;
  entityType: string;
  entityId: string;
  priority?: InAppNotificationCreateEvent['priority'];
}

/**
 * Sends marketing in-app notifications. Always best-effort: a failure is logged and reported as
 * `false`, never thrown at the action or check that caused it.
 */
@Injectable()
export class MarketingNotifier {
  private readonly logger = new Logger(MarketingNotifier.name);

  constructor(private readonly rabbit: MarketingRabbitPublisher) {}

  /** Active holders of a permission ("resource:ACTION"), plus tenant admins. */
  async holders(tenantId: string, permission: string): Promise<string[]> {
    const [resource, action] = permission.split(':');
    const users = await this.rabbit.resolvePermissionRecipients({
      tenantId,
      resource,
      action,
      includeTenantAdmins: true,
      activeOnly: true,
    });
    return users.map((u) => u.userId);
  }

  async send(
    recipients: Array<string | null | undefined>,
    alert: Alert,
  ): Promise<boolean> {
    const { key, ...content } = alert;
    const userIds = [...new Set(recipients.filter((id): id is string => !!id))];
    try {
      await this.rabbit.inAppCreateMany(
        userIds.map((recipientUserId) => ({
          ...content,
          eventId: `${key}:${recipientUserId}`,
          recipientUserId,
          sourceService: 'marketing-service',
        })),
      );
      return true;
    } catch (err) {
      this.logger.error(
        `Failed to send ${alert.type} notification`,
        err instanceof Error ? err.stack : JSON.stringify(err),
      );
      return false;
    }
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import {
  MarketingAppointment as Appointment,
  MarketingAppointmentStatus as Status,
  MarketingCalendarConnection as Connection,
  MarketingCalendarProvider as Provider,
} from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarOAuthClient } from './calendar-oauth.client';
import { CalendarTokenCipher } from './calendar-token.cipher';
import {
  CalendarEventInput,
  CalendarEventsClient,
} from './calendar-events.client';
import { GoogleCalendarClient } from './google-calendar.client';
import { OutlookCalendarClient } from './outlook-calendar.client';

const HOUR_MS = 60 * 60 * 1000;
/** Refresh a token this long before it expires. */
const EXPIRY_MARGIN_MS = 60 * 1000;
const SYNC_LIMIT = 100;
const RECONNECT_MESSAGE =
  'Your calendar no longer allows access. Disconnect it and connect again.';

type Outcome = 'synced' | 'removed' | 'skipped';

/**
 * Copies appointments into users' own calendars, one way. The marketer gets the event from the
 * start (tentative until approved); an assigned manager from approval. Rejected and cancelled
 * appointments are removed. Works with Outlook and Google Calendar.
 */
@Injectable()
export class CalendarSyncService {
  private readonly logger = new Logger(CalendarSyncService.name);
  /** The last sync queued for each appointment, so two quick changes cannot run at once. */
  private readonly queue = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: CalendarOAuthClient,
    private readonly cipher: CalendarTokenCipher,
    private readonly outlook: OutlookCalendarClient,
    private readonly google: GoogleCalendarClient,
  ) {}

  /** Best effort and never throws: a calendar problem must not break a booking. */
  async appointmentChanged(tenantId: string, appointmentId: string) {
    try {
      await this.inTurn(appointmentId, async () => {
        const appointment = await this.prisma.marketingAppointment.findFirst({
          where: { id: appointmentId, tenantId },
        });
        if (!appointment) return;
        const links = await this.prisma.marketingCalendarEvent.findMany({
          where: { tenantId, appointmentId },
        });
        const userIds = new Set([
          appointment.marketerUserId,
          ...(appointment.managerUserId ? [appointment.managerUserId] : []),
          ...links.map((link) => link.userId),
        ]);
        for (const userId of userIds) {
          await this.syncFor(userId, appointment).catch((error: unknown) =>
            this.warn(appointmentId, error),
          );
        }
      });
    } catch (error) {
      this.warn(appointmentId, error);
    }
  }

  /** The Sync button: push the caller's upcoming appointments to their calendar again. */
  async syncMine(user: RequestUser) {
    const { tenantId, id: userId } = user;
    const connection = await this.connectionFor(tenantId, userId);
    if (!connection) throw new BadRequestException('Connect a calendar first');
    if (!(await this.accessToken(connection))) {
      throw new ConflictException(RECONNECT_MESSAGE);
    }

    const links = await this.prisma.marketingCalendarEvent.findMany({
      where: { tenantId, userId },
      select: { appointmentId: true },
    });
    const appointments = await this.prisma.marketingAppointment.findMany({
      where: {
        tenantId,
        date: { gte: new Date(new Date().toISOString().slice(0, 10)) },
        OR: [
          { marketerUserId: userId },
          { managerUserId: userId },
          { id: { in: links.map((link) => link.appointmentId) } },
        ],
      },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: SYNC_LIMIT,
    });

    const result = { synced: 0, removed: 0, failed: 0 };
    for (const appointment of appointments) {
      try {
        const outcome = await this.inTurn(appointment.id, () =>
          this.syncFor(userId, appointment),
        );
        if (outcome !== 'skipped') result[outcome] += 1;
      } catch (error) {
        result.failed += 1;
        this.warn(appointment.id, error);
      }
    }
    return result;
  }

  /** Makes one user's calendar match one appointment. */
  private async syncFor(
    userId: string,
    appointment: Appointment,
  ): Promise<Outcome> {
    const { tenantId, id: appointmentId } = appointment;
    const connection = await this.connectionFor(tenantId, userId);
    if (!connection) return 'skipped';
    const calendar = this.clientFor(connection.provider);

    const key = { appointmentId_userId: { appointmentId, userId } };
    const found = await this.prisma.marketingCalendarEvent.findUnique({
      where: key,
    });
    // An event written to a calendar of the other provider cannot be reached from this one.
    const link = found?.provider === connection.provider ? found : null;
    const wanted = this.belongsInCalendar(userId, appointment);
    if (!wanted && !link) return 'skipped';

    const token = await this.accessToken(connection);
    if (!token) throw new Error('Calendar access was withdrawn');

    if (!wanted) {
      await calendar.delete(token, link.externalEventId);
      await this.prisma.marketingCalendarEvent.deleteMany({
        where: { id: link.id, tenantId },
      });
      return 'removed';
    }

    const event = toEvent(appointment);
    if (link && (await calendar.update(token, link.externalEventId, event))) {
      return 'synced';
    }
    const externalEventId = await calendar.create(
      token,
      event,
      // A replacement for a deleted event needs no id: reusing it could be refused as a repeat.
      link ? undefined : `${connection.id}:${appointmentId}`,
    );
    const data = { provider: connection.provider, externalEventId };
    await this.prisma.marketingCalendarEvent.upsert({
      where: key,
      create: { ...data, tenantId, appointmentId, userId },
      update: data,
    });
    return 'synced';
  }

  private clientFor(provider: Provider): CalendarEventsClient {
    return provider === Provider.GOOGLE ? this.google : this.outlook;
  }

  private belongsInCalendar(userId: string, appointment: Appointment) {
    const { status } = appointment;
    if (status === Status.REJECTED || status === Status.CANCELLED) return false;
    if (userId === appointment.marketerUserId) return true;
    return userId === appointment.managerUserId && status !== Status.PENDING;
  }

  private connectionFor(tenantId: string, userId: string) {
    return this.prisma.marketingCalendarConnection.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
    });
  }

  /** A usable access token, refreshed when needed; null if the user has to connect again. */
  private async accessToken(connection: Connection): Promise<string | null> {
    if (connection.tokenExpiresAt.getTime() > Date.now() + EXPIRY_MARGIN_MS) {
      return this.cipher.decrypt(connection.accessToken);
    }
    const grant = await this.oauth.refresh(
      connection.provider,
      this.cipher.decrypt(connection.refreshToken),
    );
    if (!grant) return null;
    await this.prisma.marketingCalendarConnection.updateMany({
      where: { id: connection.id, tenantId: connection.tenantId },
      data: {
        accessToken: this.cipher.encrypt(grant.accessToken),
        refreshToken: this.cipher.encrypt(grant.refreshToken),
        tokenExpiresAt: grant.expiresAt,
      },
    });
    return grant.accessToken;
  }

  private inTurn<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.queue.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.queue.set(key, next);
    const clear = () => {
      if (this.queue.get(key) === next) this.queue.delete(key);
    };
    void next.then(clear, clear);
    return next;
  }

  private warn(appointmentId: string, error: unknown) {
    const detail = error instanceof Error ? error.message : 'unknown error';
    this.logger.warn(
      `Calendar sync failed for appointment ${appointmentId}: ${detail}`,
    );
  }
}

/** Appointment times are Ghana wall-clock times, which are UTC. There is no tenant timezone yet. */
function toEvent(appointment: Appointment): CalendarEventInput {
  const day = appointment.date.toISOString().slice(0, 10);
  const at = (time: string) => new Date(`${day}T${time}:00Z`);
  const start = at(appointment.startTime);
  const pending = appointment.status === Status.PENDING;
  return {
    title: `Appointment: ${appointment.prospectName}${pending ? ' (pending approval)' : ''}`,
    description: [
      `Marketer: ${appointment.marketerName}`,
      appointment.managerName ? `Manager: ${appointment.managerName}` : '',
      appointment.comment ?? '',
    ]
      .filter(Boolean)
      .join('\n'),
    start,
    end: appointment.endTime
      ? at(appointment.endTime)
      : new Date(start.getTime() + HOUR_MS),
    tentative: pending,
  };
}

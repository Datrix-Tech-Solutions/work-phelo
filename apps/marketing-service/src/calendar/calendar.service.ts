import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import { MarketingCalendarProvider as Provider } from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { CalendarOAuthClient } from './calendar-oauth.client';
import { CalendarTokenCipher } from './calendar-token.cipher';
import { CompleteCalendarConnectionDto } from './dto/calendar.dto';

const STATE_TTL_MS = 10 * 60 * 1000;
const STALE_STATE_MESSAGE =
  'This connection link has expired. Start again from Appointments.';

interface OAuthState {
  tenantId: string;
  userId: string;
  provider: Provider;
  expiresAt: number;
}

/** A user's own calendar connection. Everything is scoped to the caller. */
@Injectable()
export class CalendarService implements OnModuleInit {
  private readonly logger = new Logger(CalendarService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: CalendarOAuthClient,
    private readonly cipher: CalendarTokenCipher,
  ) {}

  /** Says at startup why a provider will show as "not set up". Names only, never values. */
  onModuleInit() {
    for (const provider of Object.values(Provider)) {
      const names = this.setupIssues(provider);
      if (names.length) {
        this.logger.warn(
          `Calendar sync for ${provider} is off. Missing or invalid: ${names.join(', ')}`,
        );
      }
    }
  }

  /** What a provider still needs before it can be offered. Names only, never values. */
  private setupIssues(provider: Provider): string[] {
    return [
      ...(this.cipher.isConfigured()
        ? []
        : [
            'CALENDAR_TOKEN_ENCRYPTION_KEY (must be 32 bytes as hex or base64)',
          ]),
      ...this.oauth.missingSettings(provider),
    ];
  }

  async status(user: RequestUser) {
    const row = await this.prisma.marketingCalendarConnection.findUnique({
      where: this.owner(user),
    });
    return {
      connection: row ? this.respond(row) : null,
      providers: {
        GOOGLE: this.isAvailable(Provider.GOOGLE),
        MICROSOFT: this.isAvailable(Provider.MICROSOFT),
      },
      // Only administrators can fix these, so only they are told what is missing.
      setupIssues: ['SUPER_ADMIN', 'TENANT_ADMIN'].includes(user.role)
        ? {
            GOOGLE: this.setupIssues(Provider.GOOGLE),
            MICROSOFT: this.setupIssues(Provider.MICROSOFT),
          }
        : null,
    };
  }

  /** Where to send the browser so the user can allow access. */
  start(user: RequestUser, provider: Provider) {
    this.assertAvailable(provider);
    const state: OAuthState = {
      tenantId: user.tenantId,
      userId: user.id,
      provider,
      expiresAt: Date.now() + STATE_TTL_MS,
    };
    return {
      url: this.oauth.authorizeUrl(
        provider,
        this.cipher.encrypt(JSON.stringify(state)),
      ),
    };
  }

  /** Finishes the flow. Connecting again replaces the user's earlier calendar. */
  async complete(user: RequestUser, dto: CompleteCalendarConnectionDto) {
    const { provider } = this.readState(user, dto.state);
    this.assertAvailable(provider);
    const grant = await this.oauth.exchangeCode(provider, dto.code);

    const data = {
      provider,
      accountEmail: grant.accountEmail,
      accessToken: this.cipher.encrypt(grant.accessToken),
      refreshToken: this.cipher.encrypt(grant.refreshToken),
      tokenExpiresAt: grant.expiresAt,
    };
    const row = await this.prisma.marketingCalendarConnection.upsert({
      where: this.owner(user),
      create: { ...data, tenantId: user.tenantId, userId: user.id },
      update: data,
    });
    return this.respond(row);
  }

  async disconnect(user: RequestUser): Promise<void> {
    const row = await this.prisma.marketingCalendarConnection.findUnique({
      where: this.owner(user),
    });
    if (!row) return;
    await this.prisma.marketingCalendarConnection.deleteMany({
      where: { id: row.id, tenantId: user.tenantId, userId: user.id },
    });

    let refreshToken: string;
    try {
      refreshToken = this.cipher.decrypt(row.refreshToken);
    } catch {
      return; // The key changed; there is nothing readable to revoke.
    }
    await this.oauth.revoke(row.provider, refreshToken);
  }

  /** The state must be ours, unexpired, and issued to this same user. */
  private readState(user: RequestUser, value: string): OAuthState {
    let state: OAuthState;
    try {
      state = JSON.parse(this.cipher.decrypt(value)) as OAuthState;
    } catch {
      throw new BadRequestException(STALE_STATE_MESSAGE);
    }
    if (
      state.userId !== user.id ||
      state.tenantId !== user.tenantId ||
      !(state.expiresAt > Date.now())
    ) {
      throw new BadRequestException(STALE_STATE_MESSAGE);
    }
    return state;
  }

  private isAvailable(provider: Provider) {
    return this.cipher.isConfigured() && this.oauth.isConfigured(provider);
  }

  private assertAvailable(provider: Provider) {
    if (!this.isAvailable(provider)) {
      throw new ServiceUnavailableException(
        'This calendar connection is not set up yet',
      );
    }
  }

  private owner(user: RequestUser) {
    return {
      tenantId_userId: { tenantId: user.tenantId, userId: user.id },
    };
  }

  /** Never includes the tokens. */
  private respond(row: {
    provider: Provider;
    accountEmail: string | null;
    updatedAt: Date;
  }) {
    return {
      provider: row.provider,
      accountEmail: row.accountEmail,
      connectedAt: row.updatedAt,
    };
  }
}

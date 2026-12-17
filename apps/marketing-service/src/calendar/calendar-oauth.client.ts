import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { MarketingCalendarProvider as Provider } from '../../prisma/generated/client';

interface ProviderConfig {
  authorizeUrl: string;
  tokenUrl: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  scopes: string[];
  /** The scope that must be granted for events to be written. */
  calendarScope: string;
  authorizeParams: Record<string, string>;
}

const PROVIDERS: Record<Provider, ProviderConfig> = {
  GOOGLE: {
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenUrl: 'https://oauth2.googleapis.com/token',
    clientIdEnv: 'GOOGLE_CALENDAR_CLIENT_ID',
    clientSecretEnv: 'GOOGLE_CALENDAR_CLIENT_SECRET',
    scopes: [
      'openid',
      'email',
      'https://www.googleapis.com/auth/calendar.events',
    ],
    calendarScope: 'calendar.events',
    // Both are needed for Google to return a refresh token every time.
    authorizeParams: { access_type: 'offline', prompt: 'consent' },
  },
  MICROSOFT: {
    authorizeUrl:
      'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    clientIdEnv: 'MICROSOFT_CALENDAR_CLIENT_ID',
    clientSecretEnv: 'MICROSOFT_CALENDAR_CLIENT_SECRET',
    scopes: ['openid', 'email', 'offline_access', 'Calendars.ReadWrite'],
    calendarScope: 'calendars.readwrite',
    authorizeParams: { prompt: 'select_account' },
  },
};

const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const TIMEOUT_MS = 10_000;

export interface CalendarGrant {
  accessToken: string;
  refreshToken: string;
  expiresAt: Date;
  accountEmail: string | null;
}

/** The OAuth calls to Google and Microsoft. */
@Injectable()
export class CalendarOAuthClient {
  private readonly logger = new Logger(CalendarOAuthClient.name);

  /** Names (never values) of the settings a provider still needs. */
  missingSettings(provider: Provider): string[] {
    const config = PROVIDERS[provider];
    return [
      config.clientIdEnv,
      config.clientSecretEnv,
      'CALENDAR_OAUTH_REDIRECT_URL',
    ].filter((name) => !process.env[name]?.trim());
  }

  isConfigured(provider: Provider): boolean {
    const config = PROVIDERS[provider];
    return Boolean(
      process.env[config.clientIdEnv] &&
      process.env[config.clientSecretEnv] &&
      process.env.CALENDAR_OAUTH_REDIRECT_URL,
    );
  }

  authorizeUrl(provider: Provider, state: string): string {
    const config = PROVIDERS[provider];
    const params = new URLSearchParams({
      client_id: process.env[config.clientIdEnv],
      redirect_uri: process.env.CALENDAR_OAUTH_REDIRECT_URL,
      response_type: 'code',
      scope: config.scopes.join(' '),
      state,
      ...config.authorizeParams,
    });
    return `${config.authorizeUrl}?${params.toString()}`;
  }

  async exchangeCode(provider: Provider, code: string): Promise<CalendarGrant> {
    const config = PROVIDERS[provider];
    let response: Response;
    try {
      response = await fetch(config.tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: process.env[config.clientIdEnv],
          client_secret: process.env[config.clientSecretEnv],
          redirect_uri: process.env.CALENDAR_OAUTH_REDIRECT_URL,
          grant_type: 'authorization_code',
          code,
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new BadGatewayException(
        'The calendar provider could not be reached',
      );
    }

    const body = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
      id_token?: string;
      error?: string;
    };
    if (!response.ok || !body.access_token) {
      // Only the provider's error code is logged; the body can carry tokens.
      this.logger.warn(
        `${provider} token exchange failed: ${response.status} ${body.error ?? ''}`,
      );
      throw new BadRequestException(
        'The calendar could not be connected. Please try again.',
      );
    }
    if (!body.scope?.toLowerCase().includes(config.calendarScope)) {
      throw new BadRequestException(
        'Calendar access was not allowed. Connect again and tick the calendar permission.',
      );
    }
    if (!body.refresh_token) {
      throw new BadRequestException(
        'The provider did not allow ongoing access. Please connect again.',
      );
    }

    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: new Date(Date.now() + (body.expires_in ?? 3600) * 1000),
      accountEmail: emailFromIdToken(body.id_token),
    };
  }

  /** A new access token. Returns null when the user's grant is no longer valid. */
  async refresh(
    provider: Provider,
    refreshToken: string,
  ): Promise<Omit<CalendarGrant, 'accountEmail'> | null> {
    const config = PROVIDERS[provider];
    const response = await fetch(config.tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env[config.clientIdEnv],
        client_secret: process.env[config.clientSecretEnv],
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (body.error === 'invalid_grant') return null;
    if (!response.ok || !body.access_token) {
      throw new Error(
        `${provider} token refresh failed: ${response.status} ${body.error ?? ''}`,
      );
    }
    return {
      accessToken: body.access_token,
      // Microsoft sends a new refresh token each time; Google keeps the old one.
      refreshToken: body.refresh_token ?? refreshToken,
      expiresAt: new Date(Date.now() + (body.expires_in ?? 3600) * 1000),
    };
  }

  /** Best effort. Microsoft has no revoke endpoint for a single grant. */
  async revoke(provider: Provider, refreshToken: string): Promise<void> {
    if (provider !== Provider.GOOGLE) return;
    try {
      await fetch(GOOGLE_REVOKE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: refreshToken }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      this.logger.warn('Google token revoke failed');
    }
  }
}

/** The signed-in address, for display only. The token comes straight from the provider over TLS. */
function emailFromIdToken(idToken?: string): string | null {
  const payload = idToken?.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { email?: string; preferred_username?: string };
    return claims.email ?? claims.preferred_username ?? null;
  } catch {
    return null;
  }
}

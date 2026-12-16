import { Injectable } from '@nestjs/common';

const EVENTS_URL = 'https://graph.microsoft.com/v1.0/me/events';
const TIMEOUT_MS = 10_000;

export interface CalendarEventInput {
  title: string;
  description: string;
  start: Date;
  end: Date;
  tentative: boolean;
}

/** Events in the signed-in user's Outlook calendar, through Microsoft Graph. */
@Injectable()
export class OutlookCalendarClient {
  /** `transactionId` stops a retried create from adding the event twice. */
  async create(
    accessToken: string,
    event: CalendarEventInput,
    transactionId?: string,
  ): Promise<string> {
    const response = await this.call(accessToken, 'POST', EVENTS_URL, {
      ...toGraph(event),
      ...(transactionId ? { transactionId } : {}),
    });
    if (!response.ok) this.fail('create', response);
    const body = (await response.json()) as { id: string };
    return body.id;
  }

  /** False when the event is no longer there. */
  async update(
    accessToken: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<boolean> {
    const response = await this.call(
      accessToken,
      'PATCH',
      `${EVENTS_URL}/${encodeURIComponent(eventId)}`,
      toGraph(event),
    );
    if (response.status === 404) return false;
    if (!response.ok) this.fail('update', response);
    return true;
  }

  async delete(accessToken: string, eventId: string): Promise<void> {
    const response = await this.call(
      accessToken,
      'DELETE',
      `${EVENTS_URL}/${encodeURIComponent(eventId)}`,
    );
    if (!response.ok && response.status !== 404) this.fail('delete', response);
  }

  private call(token: string, method: string, url: string, body?: object) {
    return fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  }

  private fail(action: string, response: Response): never {
    throw new Error(`Outlook event ${action} failed: ${response.status}`);
  }
}

function toGraph(event: CalendarEventInput) {
  const at = (value: Date) => ({
    dateTime: value.toISOString().slice(0, 19),
    timeZone: 'UTC',
  });
  return {
    subject: event.title,
    body: { contentType: 'text', content: event.description },
    start: at(event.start),
    end: at(event.end),
    showAs: event.tentative ? 'tentative' : 'busy',
  };
}

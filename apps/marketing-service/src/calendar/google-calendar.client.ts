import { Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import {
  CalendarEventInput,
  CalendarEventsClient,
} from './calendar-events.client';

const EVENTS_URL =
  'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const TIMEOUT_MS = 10_000;

/** Events in the signed-in user's primary Google calendar. */
@Injectable()
export class GoogleCalendarClient implements CalendarEventsClient {
  async create(
    accessToken: string,
    event: CalendarEventInput,
    transactionId?: string,
  ): Promise<string> {
    // Google accepts our own event id and answers 409 if it is already taken, which is how a
    // retry after a lost response is told apart from a new event.
    const id = transactionId
      ? createHash('sha256').update(transactionId).digest('hex')
      : undefined;
    const response = await this.call(accessToken, 'POST', EVENTS_URL, {
      ...toGoogle(event),
      ...(id ? { id } : {}),
    });

    if (response.status === 409 && id) {
      if (await this.update(accessToken, id, event)) return id;
      return this.create(accessToken, event); // That id was deleted earlier and cannot be reused.
    }
    if (!response.ok) this.fail('create', response);
    return ((await response.json()) as { id: string }).id;
  }

  async update(
    accessToken: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<boolean> {
    const response = await this.call(
      accessToken,
      'PATCH',
      `${EVENTS_URL}/${encodeURIComponent(eventId)}`,
      toGoogle(event),
    );
    if (isGone(response)) return false;
    if (!response.ok) this.fail('update', response);
    // A deleted event can still answer, marked cancelled.
    const body = (await response.json()) as { status?: string };
    return body.status !== 'cancelled';
  }

  async delete(accessToken: string, eventId: string): Promise<void> {
    const response = await this.call(
      accessToken,
      'DELETE',
      `${EVENTS_URL}/${encodeURIComponent(eventId)}`,
    );
    if (!response.ok && !isGone(response)) this.fail('delete', response);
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
    throw new Error(`Google event ${action} failed: ${response.status}`);
  }
}

const isGone = (response: Response) =>
  response.status === 404 || response.status === 410;

function toGoogle(event: CalendarEventInput) {
  const at = (value: Date) => ({
    dateTime: value.toISOString(),
    timeZone: 'UTC',
  });
  return {
    summary: event.title,
    description: event.description,
    start: at(event.start),
    end: at(event.end),
    status: event.tentative ? 'tentative' : 'confirmed',
  };
}

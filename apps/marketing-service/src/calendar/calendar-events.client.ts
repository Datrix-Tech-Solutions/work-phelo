export interface CalendarEventInput {
  title: string;
  description: string;
  start: Date;
  end: Date;
  tentative: boolean;
}

/** Writes events to one provider's calendar for the signed-in user. */
export interface CalendarEventsClient {
  /** `transactionId` stops a retried create from adding the event twice. */
  create(
    accessToken: string,
    event: CalendarEventInput,
    transactionId?: string,
  ): Promise<string>;
  /** False when the event is no longer there. */
  update(
    accessToken: string,
    eventId: string,
    event: CalendarEventInput,
  ): Promise<boolean>;
  delete(accessToken: string, eventId: string): Promise<void>;
}

import { BadRequestException } from '@nestjs/common';
import { ReportPeriod } from './datasets';

/** The request's whole days as the instants loaders read between: `to` runs to the day's end. */
export function parsePeriod(period?: { from?: string; to?: string }): ReportPeriod {
  const from = period?.from ? new Date(period.from) : undefined;
  const to = period?.to ? new Date(period.to) : undefined;
  if (from && to && from > to) {
    throw new BadRequestException('The period starts after it ends.');
  }
  if (to) to.setUTCHours(23, 59, 59, 999);
  return { from, to };
}

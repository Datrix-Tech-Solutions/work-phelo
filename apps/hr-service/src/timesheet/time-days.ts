import { Prisma } from '../../prisma/generated/client';

/** A YYYY-MM-DD day as the database holds dates, and back. */
export const toDbDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const toDayKey = (date: Date) => date.toISOString().slice(0, 10);

const DAY_MS = 86_400_000;

/**
 * The day, week (Sunday to Saturday) or month holding a day, going by how often time is submitted.
 * Days are YYYY-MM-DD.
 */
export function submissionPeriod(
  frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY',
  day: string,
): { from: string; to: string } {
  if (frequency === 'DAILY') return { from: day, to: day };
  const date = toDbDate(day);
  if (frequency === 'WEEKLY') {
    const sunday = new Date(date.getTime() - date.getUTCDay() * DAY_MS);
    return {
      from: toDayKey(sunday),
      to: toDayKey(new Date(sunday.getTime() + 6 * DAY_MS)),
    };
  }
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  return {
    from: toDayKey(new Date(Date.UTC(year, month, 1))),
    to: toDayKey(new Date(Date.UTC(year, month + 1, 0))),
  };
}

export const toMinutes = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};
export const toTime = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');

/**
 * Holds, until the transaction ends, anyone else changing these people's time or locks, so a day can't
 * be locked or filled in between a check and the write that relies on it.
 */
export async function holdPeoplesTime(
  tx: Prisma.TransactionClient,
  tenantId: string,
  employeeIds: string[],
) {
  // Always in the same order, so two requests can't each wait for the other.
  for (const employeeId of [...employeeIds].sort()) {
    const key = `time-sheet:${tenantId}:${employeeId}`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
  }
}

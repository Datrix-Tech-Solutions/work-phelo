import { Prisma } from '../../prisma/generated/client';

/** A YYYY-MM-DD day as the database holds dates, and back. */
export const toDbDate = (day: string) => new Date(`${day}T00:00:00.000Z`);
export const toDayKey = (date: Date) => date.toISOString().slice(0, 10);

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

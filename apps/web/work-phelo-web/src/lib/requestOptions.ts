import type {
  AllocationBlock,
  TransportPurpose,
  TransportRequestStatus,
  VehicleCondition,
} from '@/types/marketing';

export const REQUEST_STATUS_BADGES: Record<
  TransportRequestStatus,
  { label: string; variant: 'success' | 'info' | 'danger' | 'warning' | 'neutral' }
> = {
  PENDING: { label: 'Pending', variant: 'warning' },
  APPROVED: { label: 'Approved', variant: 'success' },
  ON_ROUTE: { label: 'On route', variant: 'info' },
  COMPLETED: { label: 'Completed', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
  CANCELLED: { label: 'Cancelled', variant: 'neutral' },
};

/** Requests still in play (waiting, approved or out on a trip) vs. ones that are over. */
export const ACTIVE_REQUEST_STATUSES: TransportRequestStatus[] = [
  'PENDING',
  'APPROVED',
  'ON_ROUTE',
];
export const HISTORY_REQUEST_STATUSES: TransportRequestStatus[] = [
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
];

/** "YYYY-MM-DD" → "20 Oct 2026", read as a calendar date so timezones can't shift it. */
export function formatTravelDate(date: string): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

/** "08:30" → "08:30 AM" */
export function formatClock(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${String(hours % 12 || 12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

/** How a trip's real return compares with the planned one, e.g. "40 min late". */
export function describeReturn(minutesLate: number | null): string | null {
  if (minutesLate === null) return null;
  if (minutesLate === 0) return 'On time';
  const abs = Math.abs(minutesLate);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  const amount = [hours ? `${hours} hr` : '', minutes ? `${minutes} min` : '']
    .filter(Boolean)
    .join(' ');
  return minutesLate > 0 ? `${amount} late` : `${amount} early`;
}

/** Whole minutes from one HH:mm to another on the same day (negative if `to` is earlier). */
export function minutesBetween(from: string, to: string): number {
  const toMinutes = (value: string) => {
    const [hours, minutes] = value.split(':').map(Number);
    return hours * 60 + minutes;
  };
  return toMinutes(to) - toMinutes(from);
}

export const CONDITION_OPTIONS: { value: VehicleCondition; label: string }[] = [
  { value: 'NEW', label: 'New' },
  { value: 'GOOD', label: 'Good' },
  { value: 'FAIR', label: 'Fair' },
  { value: 'POOR', label: 'Poor' },
];

export const CONDITION_LABELS: Record<VehicleCondition, string> = {
  NEW: 'New',
  GOOD: 'Good',
  FAIR: 'Fair',
  POOR: 'Poor',
};

export const PURPOSE_OPTIONS: { value: TransportPurpose; label: string }[] = [
  { value: 'MARKETING', label: 'Marketing' },
  // Operations and personal trips are combined; new ones are stored as operations.
  { value: 'OPERATIONS', label: 'Miscellaneous' },
];

export const PURPOSE_LABELS: Record<TransportPurpose, string> = {
  MARKETING: 'Marketing',
  OPERATIONS: 'Miscellaneous',
  PERSONAL: 'Miscellaneous',
};

/** What to show when a request has no set departure time. */
export const NO_SET_TIME = 'No set time';

/**
 * "08:00 AM – 05:00 PM", "08:00 AM · no return time", "No set time · until 05:00 PM" or
 * "No set time" when the times weren't given.
 */
export function formatWindow(departureTime: string | null, returnTime: string | null): string {
  if (!departureTime) {
    return returnTime ? `${NO_SET_TIME} · until ${formatClock(returnTime)}` : NO_SET_TIME;
  }
  return returnTime
    ? `${formatClock(departureTime)} – ${formatClock(returnTime)}`
    : `${formatClock(departureTime)} · no return time`;
}

/** Why a vehicle or driver can't be picked for a trip's date and times. */
export const ALLOCATION_BLOCK_TAGS: Record<AllocationBlock, string> = {
  MAINTENANCE: 'Under maintenance',
  DOCUMENTS: 'Documents expired',
  OVERDUE: 'On a trip',
  BOOKED: 'Booked',
};

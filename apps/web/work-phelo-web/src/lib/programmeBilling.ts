import { formatMoney, formatWorked } from '@/lib/timesheetTime';
import type { ProgrammeMember, ProgrammeSummary } from '@/lib/programmeSummary';
import type {
  BillingMethod,
  Programme,
  ProgrammeBilling,
  ProgrammeTracking,
  TrackingMethod,
} from '@/types/timesheet';

export const BILLING_METHODS: { value: BillingMethod; label: string; description: string }[] = [
  {
    value: 'PER_PERSON',
    label: 'Per person',
    description: 'Each member’s time is billed at their own rate.',
  },
  {
    value: 'PROJECT_RATE',
    label: 'Project rate',
    description: 'All time is billed at one rate: the budget divided by the estimated hours.',
  },
  {
    value: 'FIXED_FEE',
    label: 'Fixed fee',
    description: 'One agreed amount, whatever the time logged.',
  },
];

export const TRACKING_METHODS: { value: TrackingMethod; label: string; description: string }[] = [
  {
    value: 'HOURS',
    label: 'Total hours',
    description: 'Follow the hours logged against a number of hours you choose.',
  },
  {
    value: 'COST',
    label: 'Cost',
    description:
      'Follow the cost of the time, at each member’s rate, against an amount you choose.',
  },
];

export const DEFAULT_ALERT_PERCENT = 80;

export function billingOf(programme: Programme): ProgrammeBilling {
  return programme.billing ?? { method: 'PER_PERSON' };
}

export function fixedFeeOf(programme: Programme): number {
  return programme.billing?.fixedFee ?? programme.budget;
}

/** The rate a member's time is billed at, or null on a fixed fee, which doesn't go by the hour. */
export function billedRate(
  method: BillingMethod,
  member: ProgrammeMember,
  projectRate: number,
): number | null {
  if (method === 'FIXED_FEE') return null;
  return method === 'PROJECT_RATE' ? projectRate : member.rate;
}

export function memberAmount(
  method: BillingMethod,
  member: ProgrammeMember,
  projectRate: number,
): number | null {
  const rate = billedRate(method, member, projectRate);
  return rate === null ? null : (member.minutes / 60) * rate;
}

/** What the programme comes to on its billing method. */
export function amountToBill(programme: Programme, summary: ProgrammeSummary): number {
  const { method } = billingOf(programme);
  if (method === 'FIXED_FEE') return fixedFeeOf(programme);
  return summary.members.reduce((sum, m) => sum + (memberAmount(method, m, summary.rate) ?? 0), 0);
}

export type TrackingState = 'ok' | 'close' | 'over';

export interface TrackingStatus {
  method: TrackingMethod;
  state: TrackingState;
  /** The share of the limit used, in percent. */
  percent: number;
  /** For example "12h 30m of 40h". */
  summary: string;
  alertPercent: number;
}

/** How far the tracked figure has got to its limit, or null when tracking isn't set up. */
export function trackingStatus(
  tracking: ProgrammeTracking | undefined,
  summary: ProgrammeSummary,
): TrackingStatus | null {
  if (!tracking) return null;
  const hours = tracking.method === 'HOURS';
  const limit = hours ? tracking.hours : tracking.cost;
  if (limit <= 0) return null;
  const used = hours ? summary.minutes / 60 : summary.cost;
  const percent = Math.round((used / limit) * 100);

  return {
    method: tracking.method,
    state: percent > 100 ? 'over' : percent >= tracking.alertPercent ? 'close' : 'ok',
    percent,
    summary: hours
      ? `${summary.minutes ? formatWorked(summary.minutes) : '0h'} of ${limit}h`
      : `${formatMoney(used)} of ${formatMoney(limit)}`,
    alertPercent: tracking.alertPercent,
  };
}

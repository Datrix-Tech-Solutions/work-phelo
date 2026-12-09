import type { FleetIntervalUnit, FleetStatus, OfficerStatus } from '@/types/marketing';

export { VEHICLE_TYPE_OPTIONS } from '@/lib/assetOptions';

export const FUEL_TYPE_OPTIONS = [
  { value: 'PETROL', label: 'Petrol' },
  { value: 'DIESEL', label: 'Diesel' },
  { value: 'ELECTRIC', label: 'Electric' },
  { value: 'HYBRID', label: 'Hybrid' },
  { value: 'LPG', label: 'LPG' },
  { value: 'OTHER', label: 'Other' },
];

export const FLEET_STATUS_OPTIONS: { value: FleetStatus; label: string }[] = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'BOOKED', label: 'Booked' },
  { value: 'ON_ROUTE', label: 'On route' },
  { value: 'DOCUMENTS_EXPIRED', label: 'Documents expired' },
  { value: 'MAINTENANCE', label: 'Under Maintenance' },
  { value: 'RETIRED', label: 'Retired' },
];

export const FLEET_STATUS_STYLES: Record<FleetStatus, { label: string; text: string; bg: string }> =
  {
    AVAILABLE: { label: 'Available', text: 'text-green-700', bg: 'bg-green-50' },
    BOOKED: { label: 'Booked', text: 'text-violet-700', bg: 'bg-violet-50' },
    ON_ROUTE: { label: 'On route', text: 'text-blue-700', bg: 'bg-blue-50' },
    DOCUMENTS_EXPIRED: { label: 'Documents expired', text: 'text-red-700', bg: 'bg-red-50' },
    MAINTENANCE: { label: 'Maintenance', text: 'text-yellow-700', bg: 'bg-yellow-50' },
    RETIRED: { label: 'Retired', text: 'text-gray-500', bg: 'bg-gray-100' },
  };

export const OFFICER_STATUS_OPTIONS: { value: OfficerStatus; label: string }[] = [
  { value: 'AVAILABLE', label: 'Available' },
  { value: 'BOOKED', label: 'Booked' },
  { value: 'ON_ROUTE', label: 'On route' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'LEFT', label: 'Left company' },
];

export const OFFICER_STATUS_STYLES: Record<
  OfficerStatus,
  { label: string; text: string; bg: string }
> = {
  AVAILABLE: { label: 'Available', text: 'text-green-700', bg: 'bg-green-50' },
  BOOKED: { label: 'Booked', text: 'text-violet-700', bg: 'bg-violet-50' },
  ON_ROUTE: { label: 'On route', text: 'text-blue-700', bg: 'bg-blue-50' },
  INACTIVE: { label: 'Inactive', text: 'text-gray-500', bg: 'bg-gray-100' },
  LEFT: { label: 'Left company', text: 'text-gray-500', bg: 'bg-gray-100' },
};

export const labelFor = (options: { value: string; label: string }[], value: string | null) =>
  options.find((option) => option.value === value)?.label ?? value ?? '—';

/** What to show when a vehicle has no registration number on its HR asset. */
export const NO_REGISTRATION = 'No registration number';

export const SERVICE_KIND_OPTIONS: { value: 'MAINTENANCE' | 'REPAIR'; label: string }[] = [
  { value: 'MAINTENANCE', label: 'Maintenance (scheduled service)' },
  { value: 'REPAIR', label: 'Repair' },
];

export const MAINTENANCE_STATE_STYLES: Record<
  'OK' | 'DUE_SOON' | 'OVERDUE',
  { label: string; text: string }
> = {
  OK: { label: 'On schedule', text: 'text-green-600' },
  DUE_SOON: { label: 'Due soon', text: 'text-amber-600' },
  OVERDUE: { label: 'Overdue', text: 'text-red-600' },
};

export const INTERVAL_UNIT_OPTIONS: { value: FleetIntervalUnit; label: string }[] = [
  { value: 'DAYS', label: 'Days' },
  { value: 'WEEKS', label: 'Weeks' },
  { value: 'MONTHS', label: 'Months' },
];

/** The longest interval the API accepts, per unit. */
export const MAX_INTERVAL: Record<FleetIntervalUnit, number> = {
  DAYS: 1825,
  WEEKS: 260,
  MONTHS: 60,
};

/** "6 months", "1 week". */
export function describeInterval(value: number, unit: FleetIntervalUnit): string {
  const noun = unit.toLowerCase().slice(0, -1);
  return `${value} ${value === 1 ? noun : `${noun}s`}`;
}

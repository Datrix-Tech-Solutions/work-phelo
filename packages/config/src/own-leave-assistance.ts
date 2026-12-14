export const OWN_LEAVE_PERMISSION = 'leave-self:VIEW';
export const OWN_LEAVE_HR_PATH = '/leave/assistance/own-annual-balance';
export const OWN_LEAVE_PUBLIC_PATH = '/api/v1/hr' + OWN_LEAVE_HR_PATH;
export const OWN_LEAVE_OPERATION = 'hr.own_annual_leave_balance';
export const OWN_LEAVE_PROOF_SECONDS = 10;

export interface OwnLeaveBalance {
  status: 'available';
  year: number;
  availableDays: number;
  asOf: string;
}

export function ownLeavePrototypeEnabled(env: NodeJS.ProcessEnv): boolean {
  return (
    env.OWN_LEAVE_PROTOTYPE_ENABLED === 'true' &&
    env.DEPLOY_ENV === 'local' &&
    (env.NODE_ENV === 'development' || env.NODE_ENV === 'test')
  );
}

export function isOwnLeaveBalance(input: unknown): input is OwnLeaveBalance {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const value = input as Record<string, unknown>;
  if (
    Object.keys(value).length !== 4 ||
    value.status !== 'available' ||
    typeof value.year !== 'number' ||
    !Number.isInteger(value.year) ||
    typeof value.availableDays !== 'number' ||
    !Number.isSafeInteger(value.availableDays) ||
    value.availableDays < 0 ||
    typeof value.asOf !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.asOf)
  )
    return false;
  const asOf = new Date(value.asOf);
  return (
    Number.isFinite(asOf.getTime()) &&
    asOf.toISOString() === value.asOf &&
    asOf.getUTCFullYear() === value.year
  );
}

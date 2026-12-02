import { RequestUser } from '@work-phelo/types';
import { hasPermissionRule, isCompanyAdminUser } from '../auth/access-scope';

const has = (user: RequestUser, ...rules: string[]) =>
  isCompanyAdminUser(user) ||
  user.role === 'SUPER_ADMIN' ||
  rules.some((rule) => hasPermissionRule(user, rule));

/** What a person may do across Time Sheet, before what being on a programme adds. */
export const timeAccess = {
  seeAllProgrammes: (user: RequestUser) =>
    // Money is by programme, so seeing all of it includes seeing them all.
    has(
      user,
      'timesheet.programmes:VIEW',
      'timesheet.programmes:EDIT',
      'timesheet.finances:VIEW',
    ),
  createProgrammes: (user: RequestUser) =>
    has(user, 'timesheet.programmes:CREATE'),
  editProgrammes: (user: RequestUser) => has(user, 'timesheet.programmes:EDIT'),
  seeFinances: (user: RequestUser) => has(user, 'timesheet.finances:VIEW'),
  /** Time other people logged. */
  seeAllTime: (user: RequestUser) =>
    // Costs are worked out from time, so seeing money includes seeing it.
    has(user, 'timesheet.entries:VIEW', 'timesheet.finances:VIEW'),
  createInvoices: (user: RequestUser) => has(user, 'timesheet.finances:CREATE'),
  lockTime: (user: RequestUser) => has(user, 'timesheet.locks:EDIT'),
  /** What each person costs, which comes from their salary: Manage Payroll, so RUN and EDIT. */
  seePayrollCost: (user: RequestUser) =>
    has(user, 'payroll:RUN') && has(user, 'payroll:EDIT'),
  /** Everyone's submitted time, not only your own. */
  seeAllApprovals: (user: RequestUser) =>
    has(user, 'timesheet.approvals:VIEW', 'timesheet.approvals:EDIT'),
  /** Approving and rejecting submitted time, and setting how often it is submitted. */
  decideApprovals: (user: RequestUser) => has(user, 'timesheet.approvals:EDIT'),
  seeClients: (user: RequestUser) =>
    has(
      user,
      'timesheet.programmes:VIEW',
      'timesheet.programmes:CREATE',
      'timesheet.programmes:EDIT',
    ),
  editClients: (user: RequestUser) =>
    has(user, 'timesheet.programmes:CREATE', 'timesheet.programmes:EDIT'),
};

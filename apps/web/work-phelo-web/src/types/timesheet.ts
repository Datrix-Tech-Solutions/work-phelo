import type { PickedProjectClient } from '@/components/molecules/hr/projects/ProjectClientSelect';

export interface ProgrammeInput {
  name: string;
  /** The project management project it was filled in from, if any. */
  sourceProjectId?: string;
  donor?: PickedProjectClient;
  managerId: string;
  memberIds: string[];
  /** YYYY-MM-DD, or '' when not set. */
  startDate: string;
  endDate: string;
  budget: number;
  estimatedHours: number;
}

/** A new programme, which may start with another's activities and set-up. */
export type NewProgramme = ProgrammeInput &
  Partial<Pick<Programme, 'activities' | 'memberRates' | 'billing' | 'tracking'>>;

/** How a programme's time is turned into an amount to bill. */
export type BillingMethod = 'PER_PERSON' | 'PROJECT_RATE' | 'FIXED_FEE';

export interface ProgrammeBilling {
  method: BillingMethod;
  /** For a fixed fee; the budget when not set. */
  fixedFee?: number;
}

/** What budget tracking follows. It is for reporting and doesn't change what is billed. */
export type TrackingMethod = 'HOURS' | 'COST';

export interface ProgrammeTracking {
  method: TrackingMethod;
  /** The hours to track against. Kept when the method is switched, so it isn't lost. */
  hours: number;
  /** The amount to track the cost against. */
  cost: number;
  /** The share of the figure used, in percent, from which it is called close to the limit. */
  alertPercent: number;
}

export interface Programme extends ProgrammeInput {
  id: string;
  /** What the signed-in person may do with it, as the server decides. */
  access?: { edit: boolean; finances: boolean; addActivities: boolean };
  /** Each activity's id, by its name in lower case. */
  activityIds?: Record<string, string>;
  /** Put away: no more time is logged against it, but what it has is kept. */
  archived?: boolean;
  /** The activities time can be logged against. Missing on a programme saved before they existed. */
  activities?: string[];
  /** The activities marked as done. No more time is logged against them until reopened. */
  completedActivities?: string[];
  /** When each was marked as done (ISO), keyed by the activity's name in lower case. */
  activityCompletedAt?: Record<string, string>;
  /** An hourly rate set for a member, by employee id. A member without one is valued at the project's rate. */
  memberRates?: Record<string, number>;
  /** Missing until set up; billed per person until then. */
  billing?: ProgrammeBilling;
  /** Missing until set up. */
  tracking?: ProgrammeTracking;
}

/** What is kept about a donor or client beyond the name project management stores. */
export interface DonorClientDetails {
  businessType: string;
  country: string;
  address: string;
  contactPerson: string;
  phone: string;
  /** Put away: not offered for new projects or invoices, but what it has is kept. */
  archived?: boolean;
}

export interface TimeEntryInput {
  employeeId: string;
  programmeId: string;
  /** YYYY-MM-DD */
  date: string;
  activity: string;
  /** HH:mm, 24-hour. */
  startTime: string;
  endTime: string;
}

export interface TimeEntry extends TimeEntryInput {
  id: string;
  /** When it was saved (ISO). Missing on records from before this was kept. */
  createdAt?: string;
  /** Set while the time is waiting for approval or approved, when it can't be changed. */
  approval?: 'PENDING' | 'APPROVED' | null;
}

/** Time added up: one person's on one activity of a programme. */
export interface TimeTotal {
  programmeId: string;
  employeeId: string;
  activity: string;
  minutes: number;
  /** How many entries it came from. */
  entries: number;
}

export interface InvoiceLine {
  name: string;
  amount: number;
  /** The programme the line bills for. One invoice may cover several. */
  programmeId?: string;
}

export interface InvoiceInput {
  number: string;
  client: PickedProjectClient;
  /** YYYY-MM-DD. */
  issueDate: string;
  dueDate: string;
  currency: string;
  lines: InvoiceLine[];
}

export interface Invoice extends InvoiceInput {
  id: string;
  /**
   * What Accounting last reported, e.g. DRAFT, POSTED, REVERSED or REJECTED. Null for a marketing
   * client's, which Accounting reports to marketing.
   */
  state: string | null;
  /** ISO. */
  createdAt: string;
}

/** The hours a person aims for, and the working time they are paced against. */
export interface TimeGoals {
  /** 0 when not set. */
  dailyHours: number;
  weeklyHours: number;
  /** The days worked, 0 for Sunday to 6 for Saturday. */
  workDays: number[];
  /** HH:mm, 24-hour. */
  dayStart: string;
  dayEnd: string;
}

export type ApprovalFrequency = 'Daily' | 'Weekly' | 'Monthly';

export type ApprovalDecision = 'Approved' | 'Rejected';

/** One person's submitted time, waiting to be approved or rejected until it has a decision. */
export interface TimeApproval {
  id: string;
  name: string;
  pendingMinutes: number;
  frequency: ApprovalFrequency;
  submittedAt: string;
  employeeId: string;
  /** The period submitted, YYYY-MM-DD, inclusive. */
  from: string;
  to: string;
  decision?: ApprovalDecision;
  /** ISO. */
  decidedAt?: string;
  /** Why it was rejected. */
  reason?: string;
}

/** An amount in one currency. Amounts in different currencies are never added together. */
export interface CostLine {
  currency: string;
  amount: number;
}

/** One person's approved time in a report. `cost` is only there for someone allowed to see it. */
export interface UserReportRow {
  employeeId: string;
  name: string;
  minutes: number;
  /** Minutes by programme id. */
  byProject: Record<string, number>;
  cost?: CostLine[];
  /** Some of the time had no currency, as the person has no payroll group, so isn't in `cost`. */
  costIncomplete?: boolean;
}

export interface UserReport {
  projects: { id: string; name: string }[];
  people: UserReportRow[];
}

/** One project's approved time in a report. `cost` is only there for someone allowed to see it. */
export interface ProjectReportRow {
  programmeId: string;
  name: string;
  minutes: number;
  cost?: CostLine[];
  costIncomplete?: boolean;
}

import { IN_APP_GUIDANCE_QUESTIONS } from './guidance-questions';

const purpose = 'in-app-product-guidance';
const maxIdBytes = 64;
const maxQuestionBytes = 256;
const maxAnswerBytes = 1_024;
const maxPublishedEntries = 4;
const maxPublicationBytes = 8_192;

type ReleaseEntry = Readonly<
  { id: string } & (
    | { status: 'draft'; answer: string | null }
    | { status: 'published'; answer: string }
    | { status: 'withdrawn'; answer: null }
  )
>;
type Release = Readonly<{
  version: `workphelo-in-app-guidance-v${number}`;
  sourceCatalogVersion: string;
  purpose: typeof purpose;
  entries: readonly ReleaseEntry[];
}>;
type Entry = Readonly<{ id: string; question: string; answer: string }>;
type Publication = Readonly<{ version: string | null; entries: readonly Entry[] }>;

const releaseEntries: readonly ReleaseEntry[] = [
  {
    id: 'demo-capabilities',
    status: 'draft',
    answer:
      'Product Guidance lets you choose from a short list of WorkPhelo questions and read a prepared answer. The panel cannot look up or change business records.',
  },
  {
    id: 'getting-started',
    status: 'published',
    answer:
      'Open your organization’s WorkPhelo sign-in page and sign in with your WorkPhelo email and password. Use the workspace navigation to open the modules available to you. If you’re missing a module you need, ask your WorkPhelo administrator to check your access.',
  },
  {
    id: 'employee-records-and-access',
    status: 'published',
    answer:
      'An employee record holds HR information. A WorkPhelo user account provides sign-in access. Adding an employee record, even with a work email, does not grant that access. If you have permission to invite users, you can select “Give this employee system access” when adding the employee to request system access and a setup invitation. For changes to existing access, contact your WorkPhelo administrator.',
  },
  {
    id: 'conversation-privacy',
    status: 'draft',
    answer:
      'This Product Guidance panel displays prepared answers and does not create or save a conversation. There is no chat history from this panel.',
  },
  {
    id: 'reset-workspace-password',
    status: 'published',
    answer:
      'On your organization’s sign-in page, select “Forgot your Password?”. Enter the email address you use for that workspace and select “Send Reset Link”. If the email arrives, open the link, enter and confirm your new password, and select “Update Password”. If the email does not arrive, check your spam folder and confirm you are using the right workspace and email address. If the link has expired, request a new one.',
  },
  {
    id: 'missing-module-access',
    status: 'draft',
    answer:
      'Start in your organization’s workspace and check the navigation. Some modules must be enabled for your organization, and some pages appear only if your account has the required access. If you need a missing module or page for your work, ask your WorkPhelo administrator to check both the workspace configuration and your permissions.',
  },
  {
    id: 'hr-request-leave',
    status: 'published',
    answer:
      'From your HR home dashboard, select “Request Leave”. Choose a leave type available to you and enter the start and end dates. Select “Submit Request”, then open “My Leave” to check the status after a successful submission. If your leave type requires a supporting document, contact HR for help before submitting.',
  },
  {
    id: 'hr-review-leave-request',
    status: 'draft',
    answer:
      'Open Leave Requests in HR and select a pending request. Review its dates and supporting information, then choose “Approve” or “Reject” and confirm. If the leave type requires a supporting document, it must be attached before you can approve.',
  },
  {
    id: 'hr-add-employee-record',
    status: 'draft',
    answer:
      'In HR, open Employees and select “Add Employee”. Fill in the required employee details. If you see “Give this employee system access”, leave it off. Select “Add Employee” to save the HR record without sending a sign-in invitation.',
  },
  {
    id: 'hr-log-own-timesheet',
    status: 'draft',
    answer:
      'Open the Time Sheet dashboard and select “Add Time” in your personal view. Choose the date, a programme or project available to you, and an activity. Enter the start and end times, then select “Save Time”. If the day is locked, you cannot save changes for that day.',
  },
  {
    id: 'payroll-view-own-payslip',
    status: 'draft',
    answer:
      'Open your HR profile and select “My Payslip”. Choose an available payslip from the list and select “Download PDF” if you need a copy. Your profile shows payslips from payroll runs that have been approved or marked paid.',
  },
  {
    id: 'payroll-run-for-approval',
    status: 'draft',
    answer:
      'Open Payroll, then “Manage Payroll”. Choose the month and payslip type, review the figures, and resolve any blockers shown on the page. Select the run payroll action for that payslip type and confirm. A successful run is sent for approval.',
  },
  {
    id: 'payroll-approve-month',
    status: 'draft',
    answer:
      'Open Payroll, then “Approve Payroll”. Find the month and review its runs and payslips. Select “Approve payroll” and confirm. This attempts to approve every run for that month that is waiting for approval. Check the result for any runs that still need attention.',
  },
  {
    id: 'accounting-save-journal-draft',
    status: 'draft',
    answer:
      'In Accounting, open “Journal Entries” and select “New Entry”. Choose “Standard”, fill in the entry details and debit and credit lines, then select “Submit for Review”. This saves the entry as a draft. Posting is a separate action that requires posting permission.',
  },
  {
    id: 'accounting-view-trial-balance',
    status: 'draft',
    answer:
      'In Accounting, open “Financial Reports” and choose “Trial Balance”. Select an as-at date, choose whether to include zero balances, and select “Generate”. Once the report is ready, you can download it as a PDF or CSV.',
  },
  {
    id: 'accounting-view-aged-receivables',
    status: 'draft',
    answer:
      'In Accounting, open “Financial Reports” and choose “Aged Receivables”. Select an as-at date and generate the report. It shows outstanding posted customer invoices grouped by customer and currency, with aging based on the due date.',
  },
];

export const IN_APP_GUIDANCE_RELEASE: Release = Object.freeze({
  version: 'workphelo-in-app-guidance-v3',
  sourceCatalogVersion: 'workphelo-in-app-guidance-catalog-v2',
  purpose,
  entries: Object.freeze(releaseEntries.map((entry) => Object.freeze(entry))),
});

function hasKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return field !== undefined && Object.hasOwn(field, 'value');
    })
  );
}

function validText(value: unknown, maxBytes: number): value is string {
  return (
    typeof value === 'string' &&
    value.length <= maxBytes &&
    value.trim().length > 0 &&
    Buffer.byteLength(value, 'utf8') <= maxBytes &&
    Buffer.from(value, 'utf8').toString('utf8') === value
  );
}

function readCanonicalQuestions(catalog: unknown) {
  if (
    !hasKeys(catalog, ['version', 'entries']) ||
    typeof catalog.version !== 'string' ||
    !/^workphelo-in-app-guidance-catalog-v[1-9]\d{0,8}$/.test(catalog.version) ||
    !Array.isArray(catalog.entries) ||
    catalog.entries.length === 0
  )
    return undefined;

  const byId = new Map<string, string>();
  const questions = new Set<string>();
  for (const entry of catalog.entries as readonly unknown[]) {
    if (
      !hasKeys(entry, ['id', 'question']) ||
      typeof entry.id !== 'string' ||
      entry.id.length > maxIdBytes ||
      !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(entry.id) ||
      !validText(entry.question, maxQuestionBytes) ||
      byId.has(entry.id) ||
      questions.has(entry.question)
    )
      return undefined;
    byId.set(entry.id, entry.question);
    questions.add(entry.question);
  }
  return { version: catalog.version, byId };
}

export function buildGuidancePublication(release: unknown): Publication | undefined {
  const source = readCanonicalQuestions(IN_APP_GUIDANCE_QUESTIONS);
  if (
    !source ||
    !hasKeys(release, ['version', 'sourceCatalogVersion', 'purpose', 'entries']) ||
    typeof release.version !== 'string' ||
    !/^workphelo-in-app-guidance-v[1-9]\d{0,8}$/.test(release.version) ||
    release.sourceCatalogVersion !== source.version ||
    release.purpose !== purpose ||
    !Array.isArray(release.entries) ||
    release.entries.length !== source.byId.size
  )
    return undefined;

  const records = new Map<string, string | null>();
  for (const entry of release.entries as readonly unknown[]) {
    if (
      !hasKeys(entry, ['id', 'status', 'answer']) ||
      typeof entry.id !== 'string' ||
      !source.byId.has(entry.id) ||
      records.has(entry.id)
    )
      return undefined;

    switch (entry.status) {
      case 'draft':
        if (entry.answer !== null && !validText(entry.answer, maxAnswerBytes)) return undefined;
        records.set(entry.id, null);
        break;
      case 'published':
        if (!validText(entry.answer, maxAnswerBytes)) return undefined;
        records.set(entry.id, entry.answer);
        break;
      case 'withdrawn':
        if (entry.answer !== null) return undefined;
        records.set(entry.id, null);
        break;
      default:
        return undefined;
    }
  }

  const entries: Entry[] = [];
  for (const [id, question] of source.byId) {
    const answer = records.get(id);
    if (typeof answer === 'string') entries.push(Object.freeze({ id, question, answer }));
  }
  if (entries.length > maxPublishedEntries) return undefined;
  const publication = Object.freeze({
    version: entries.length ? release.version : null,
    entries: Object.freeze(entries),
  });
  if (Buffer.byteLength(JSON.stringify(publication), 'utf8') <= maxPublicationBytes)
    return publication;
}

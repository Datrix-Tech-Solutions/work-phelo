/** Reviewed generic product behavior. Never populate this catalog from a tenant or a conversation. */
export const CONTEXTUAL_GUIDANCE_VERSION = 'workphelo-dev-contextual-guidance-v1';
export const TRADE_GUIDANCE_VERSION = 'workphelo-dev-contextual-guidance-v5';
export const ACCOUNTING_GUIDANCE_VERSION = 'workphelo-dev-contextual-guidance-v4';
export const HR_TIME_GUIDANCE_VERSION = 'workphelo-dev-contextual-guidance-v3';
export const HR_LEAVE_GUIDANCE_VERSION = 'workphelo-dev-contextual-guidance-v2';

export const guidanceTopics = [
  { id: 'getting-started', label: 'Getting started', module: 'Workspace' },
  { id: 'reset-workspace-password', label: 'Password reset', module: 'Auth' },
  {
    id: 'employee-records-and-access',
    label: 'Employee records and system access',
    module: 'HR and Auth',
  },
  { id: 'hr-request-leave', label: 'HR · Leave', module: 'HR' },
  { id: 'hr-log-own-timesheet', label: 'HR · Time Sheet', module: 'HR' },
  { id: 'hr-clock-in-and-out', label: 'HR · Time Clock', module: 'HR' },
  { id: 'accounting-set-up-chart', label: 'Accounting · Setup', module: 'Accounting' },
  { id: 'accounting-save-journal-draft', label: 'Accounting · Journals', module: 'Accounting' },
  {
    id: 'accounting-view-trial-balance',
    label: 'Accounting · Financial Reports',
    module: 'Accounting',
  },
  {
    id: 'accounting-create-customer-invoice',
    label: 'Accounting · Receivables',
    module: 'Accounting',
  },
  { id: 'accounting-create-supplier-bill', label: 'Accounting · Payables', module: 'Accounting' },
] as const;

type TopicId = (typeof guidanceTopics)[number]['id'];
type FollowUp = Readonly<{
  id: string;
  topic: TopicId;
  catalogVersion?:
    | typeof HR_LEAVE_GUIDANCE_VERSION
    | typeof HR_TIME_GUIDANCE_VERSION
    | typeof ACCOUNTING_GUIDANCE_VERSION
    | typeof TRADE_GUIDANCE_VERSION;
  verification?: Readonly<{
    navigation: readonly (readonly [string, string])[];
    permissions: readonly string[];
  }>;
  question: string;
  answer: string;
  sources: readonly string[];
  applicability: string;
  status: 'reviewed' | 'withdrawn';
  contentSha256: string;
  envelopeSha256: string;
}>;

export const contextualFollowUps: readonly FollowUp[] = [
  {
    id: 'open-workspace-module',
    topic: 'getting-started',
    question: 'How do I open a WorkPhelo module?',
    answer:
      'After signing in to your workspace, use the navigation to open a module available to your account.',
    sources: ['apps/ai-service/src/guidance/guidance-catalog.ts#getting-started'],
    applicability: 'Applies to modules available to the signed-in account.',
    status: 'reviewed',
    contentSha256: 'dfe10e4cff62b9e33a33c49041fb69b7cd20b9c2d87f6cb05a17c7b221359a3d',
    envelopeSha256: 'cc311f53ea5e36d4ee3900009d042aa3609e86fae12a8be2bcd46968848ccf3e',
  },
  {
    id: 'help-with-missing-module',
    topic: 'getting-started',
    question: 'Who can help if I cannot see a WorkPhelo module?',
    answer: 'Ask your WorkPhelo administrator to check your access to the module.',
    sources: ['apps/ai-service/src/guidance/guidance-catalog.ts#getting-started'],
    applicability: 'An administrator must check the actual access settings.',
    status: 'reviewed',
    contentSha256: 'f1a5309b35b3713a9b4d4a5757cdb7be57b1b63e24d0b1eb1202a2e11a8e1082',
    envelopeSha256: '014383f5e47ad59e8ea327761cbb506ff2a4a1217d070ff4716838817ea0910e',
  },
  {
    id: 'reset-email-missing',
    topic: 'reset-workspace-password',
    question: 'What should I do if the password reset email does not arrive?',
    answer:
      'Check your spam folder and confirm you are using the right workspace and email address. The reset request confirmation does not guarantee that an email was sent.',
    sources: [
      'apps/auth-service/src/auth/auth.service.ts#forgotPassword',
      'apps/ai-service/src/guidance/guidance-catalog.ts#reset-workspace-password',
    ],
    applicability:
      'Applies to the workspace email reset flow and does not confirm an account exists.',
    status: 'reviewed',
    contentSha256: 'd23dd2438895e0c4ab4053db986ac22598aecc15839890b1d06cf35638721909',
    envelopeSha256: '6cec1d6fb6dfffea64229a79df2d1ef9003e9b6c30506f475e0497a701c609d4',
  },
  {
    id: 'reset-link-expired',
    topic: 'reset-workspace-password',
    question: 'What should I do if my password reset link has expired?',
    answer:
      'Return to your workspace sign-in page, select “Forgot your Password?”, and request a new reset link. Use the new link if it arrives.',
    sources: [
      'apps/auth-service/src/auth/auth.service.ts#resetPassword',
      'apps/ai-service/src/guidance/guidance-catalog.ts#reset-workspace-password',
    ],
    applicability: 'Applies to expired workspace email reset links.',
    status: 'reviewed',
    contentSha256: '85aaf4372ff8deda8477868a7a68bced48ad1d62e15d3bd15c0afb5e269a4b02',
    envelopeSha256: '97d6f868afc5c26db9f088cd0701e9406677bc8754379590adc9a7c59bd23cea',
  },
  {
    id: 'employee-without-access',
    topic: 'employee-records-and-access',
    question: 'Can I create an employee without system access?',
    answer:
      'Yes. When adding an employee in HR, leave “Give this employee system access” off if the option is shown. This saves the employee record without sending a sign-in invitation.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/hr/employee/inviteEmployeePanel.tsx',
      'apps/hr-service/src/employees/employees.service.ts#create',
    ],
    applicability: 'Requires permission to create employee records in HR.',
    status: 'reviewed',
    contentSha256: '4a3c62c7785dab5edc21745cd286e0e455eced988523345aba860cfa4c424de5',
    envelopeSha256: '4944bdb2a793064ffae74191370535064f510592f459d5660aff18c43466d9f5',
  },
  {
    id: 'who-can-grant-employee-access',
    topic: 'employee-records-and-access',
    question: 'Who can grant an employee login access?',
    answer:
      'A user with the required HR employee and user invitation permissions can request sign-in access. The employee needs a valid login email.',
    sources: [
      'apps/hr-service/src/employees/employee-access.service.ts#assertAccessActor',
      'apps/hr-service/src/employees/employees.service.ts#create',
    ],
    applicability:
      'Creating an employee and granting access to an existing employee require the relevant employee permissions as well as permission to invite users.',
    status: 'reviewed',
    contentSha256: 'a36d415542030f7369fa6dcaa9de8cf6e0dbb9af72d6a80b7e21719ca78f221b',
    envelopeSha256: '661cb5b22db5ce944ae31caea576421f16aade9a9e8fdf3a35ebe109656a97c7',
  },
  {
    id: 'employee-access-suspended',
    topic: 'employee-records-and-access',
    question: 'What happens when employee system access is suspended?',
    answer:
      'After suspension succeeds, the employee cannot sign in to WorkPhelo with that account and existing sessions are invalidated.',
    sources: [
      'apps/hr-service/src/employees/employee-access.service.ts#lifecycle',
      'apps/auth-service/src/users/employee-access-lifecycle.service.ts',
    ],
    applicability:
      'Applies to a successfully suspended eligible employee account. A request alone does not guarantee suspension.',
    status: 'reviewed',
    contentSha256: 'f6cfa5fd10c3e52355be0837b002f3436b91bcaca2cd395c32b7eb0bd7884f6e',
    envelopeSha256: '99eace6dd17801d2b09a155f4c8b442c223ecf8f12ac0169828b1b505a473c89',
  },
  {
    id: 'employee-record-after-suspension',
    topic: 'employee-records-and-access',
    question: 'Does suspending login access remove the employee record?',
    answer:
      'No. Suspending sign-in access changes the linked user account. It leaves the separate HR employee record in place.',
    sources: [
      'apps/hr-service/src/employees/employee-access.service.ts#lifecycle',
      'apps/auth-service/src/users/employee-access-lifecycle.service.ts',
    ],
    applicability:
      'Applies to employee access suspension, a separate operation from deleting or offboarding an employee.',
    status: 'reviewed',
    contentSha256: 'ec8f0c19002d80d85215f42f78f1a2d4475baca04edf67559d0f0cfbd190c4f1',
    envelopeSha256: '8d8b6de803585b388a72d228d5f71091763dce8fd092d49dca9eddbb2583c6f3',
  },
  {
    id: 'hr-check-own-leave-balance',
    topic: 'hr-request-leave',
    catalogVersion: HR_LEAVE_GUIDANCE_VERSION,
    question: 'How do I check my leave balance?',
    answer:
      'Open your HR Profile and look under “Leave Balances” for the leave types shown for your employee profile. Available days depend on your employer’s leave settings and your eligibility. If a balance or leave type is missing, ask HR to check your employee profile and leave settings.',
    sources: [
      'apps/web/work-phelo-web/src/components/molecules/hr/employees/ProfileLeaveBalancesSection.tsx',
      'apps/hr-service/src/leave/leave.controller.ts#getMyBalances',
    ],
    applicability:
      'Requires HR Leave access, a linked employee profile and the read-own-leave permission. Escalate individual balance or eligibility questions to HR.',
    status: 'reviewed',
    contentSha256: '8642b5accbb9a454c910acbb215bc324041a20cc6185fdfc7fdbe979248a9991',
    envelopeSha256: 'e29216a66e37aea24d876fa89b6f7ccc21b58ba1c61ec07a2c28513f65d73ee7',
  },
  {
    id: 'hr-review-leave-request',
    topic: 'hr-request-leave',
    catalogVersion: HR_LEAVE_GUIDANCE_VERSION,
    question: 'How do I approve or reject a leave request?',
    answer:
      'In HR, open “Leave Requests” and select a pending request. Review the details, choose “Approve” or “Reject”, and confirm. Only a company administrator or someone with leave approval access can review a request. A required supporting document must be attached before approval.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/hr/leave/LeaveRequestDetailPanel.tsx',
      'apps/hr-service/src/leave/leave.service.ts#reviewRequest',
    ],
    applicability:
      'Requires the HR Leave feature and leave approval access. Ask HR to check configuration or document handling if approval is blocked.',
    status: 'reviewed',
    contentSha256: '43db9a009caab95ceb7cc4e1050bd45281f457910dd39aad295e5de658aad842',
    envelopeSha256: '21ff07738792951df3c0904d20a5855988ed6f415559b400a77d273a041833a0',
  },
  {
    id: 'hr-cancel-own-leave-request',
    topic: 'hr-request-leave',
    catalogVersion: HR_LEAVE_GUIDANCE_VERSION,
    question: 'Can I cancel my leave request?',
    answer:
      'On the HR home dashboard, open “My Leave”, choose “Cancel” for your pending request, then confirm with “Cancel Request”. If the request has already been approved, ask HR about changing it.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/dashboard/MyLeavePanel.tsx',
      'apps/web/work-phelo-web/src/components/organisms/dashboard/CancelLeaveModal.tsx',
      'apps/hr-service/src/leave/leave.service.ts#cancelRequest',
    ],
    applicability:
      'Requires the request-leave permission and ownership of a pending request. Escalate changes to approved leave to HR.',
    status: 'reviewed',
    contentSha256: '5a743c8b096e242bf257f484d723744aa06d66612970380f7a8e98fe8f233ef4',
    envelopeSha256: 'e49377eb1c83fb35bd378aa72a12aeb7348f76c513d6e3fcd77032892c4feedc',
  },
  {
    id: 'hr-view-own-time-entries',
    topic: 'hr-log-own-timesheet',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'Where can I view my time entries?',
    answer:
      'In Time Sheet, open “Timesheets” and select the period you want to view. Open a day to see its entries. Your own time is shown by default when your account is linked to an employee profile.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/hr/timesheet/TimesheetContent.tsx',
      'apps/hr-service/src/timesheet/time-entries.service.ts',
    ],
    applicability:
      'Own entries are employee-scoped. Viewing other employees’ entries requires broader Time Sheet access.',
    status: 'reviewed',
    contentSha256: '3d0fbd277249c53163f79758f47a4d72d0a1853bc2bb1969e68c6e158e452817',
    envelopeSha256: 'f9552c313613a0c0e1b173861cebd8f03c8d0645fcfb141ab70dd5e53b1ece5e',
  },
  {
    id: 'hr-edit-submitted-time',
    topic: 'hr-log-own-timesheet',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'Can I edit a submitted time entry?',
    answer:
      'Time waiting for approval or already approved cannot be edited. If a submission is rejected, its entries can be edited and submitted again unless the day is locked.',
    sources: [
      'apps/hr-service/src/timesheet/time-entries.service.ts',
      'apps/hr-service/src/timesheet/time-approvals.service.ts',
      'apps/web/work-phelo-web/src/components/organisms/hr/timesheet/TimesheetContent.tsx',
    ],
    applicability:
      'Applies to your own entries. Only users with time-lock permissions can manage locked days.',
    status: 'reviewed',
    contentSha256: 'ae7ef52520c30510599afcdc9bbb1058d7d777e5010f79594b41cc3a0e2d03d5',
    envelopeSha256: 'c8742ca219a27e5cadbfa045ccc221f4b01488fb702a46786d85860128b6827e',
  },
  {
    id: 'hr-submit-timesheet-approval',
    topic: 'hr-log-own-timesheet',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'Does someone need to approve my timesheet?',
    answer:
      'On your own Timesheets page, select “Submit Timesheet” to send saved time for review. WorkPhelo groups submissions by your workspace’s approval frequency. An authorized approver can approve or reject them in “Approvals”.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/hr/timesheet/SubmitTimesheetButton.tsx',
      'apps/hr-service/src/timesheet/time-approvals.service.ts',
      'apps/hr-service/src/timesheet/time-access.ts',
    ],
    applicability:
      'Submitting requires a linked employee. Reviewing requires administrator or timesheet approval edit access.',
    status: 'reviewed',
    contentSha256: '2e065a698094e6d6d61d6394c2036bd5bcb1c06fd83ef52934908694ee23c4af',
    envelopeSha256: '15e08ad24c2ffb4794e9921949729a92883b20511d39b7f3e8b459c04bdc1f9a',
  },
  {
    id: 'hr-view-own-attendance-history',
    topic: 'hr-clock-in-and-out',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'Where can I view my attendance history?',
    answer:
      'Open HR → Time Clock → My Time and look for “Attendance History”. It shows your own attendance records. The separate “Records” tab is for people with attendance viewing access.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/hr/time-clock/MyTimeSection.tsx',
      'apps/hr-service/src/time/time.controller.ts',
    ],
    applicability:
      'Own history requires clock-in and clock-out access. Attendance Records uses separate read attendance permission and server scope.',
    status: 'reviewed',
    contentSha256: '202921498696d8499099820cac46c4fa1dff0122782d2f9eee8a72984430b763',
    envelopeSha256: 'e782fdd96c161a9aa15fbd405540af394754485631b233f1d366eb21162b33ff',
  },
  {
    id: 'hr-report-missed-clock-out',
    topic: 'hr-clock-in-and-out',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'What happens if I forget to clock out?',
    answer:
      'In Time Clock → My Time, select “Report Missed Entry”. Enter the date, the expected clock-out time and the reason, then submit the correction request. The attendance record is corrected only if the request is approved.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/hr/time-clock/MyTimeSection.tsx',
      'apps/web/work-phelo-web/src/components/organisms/hr/time-clock/CorrectionRequestModal.tsx',
      'apps/hr-service/src/time/time.service.ts',
    ],
    applicability:
      'Requires permission to clock in and out and a linked employee record. Contact HR if you cannot submit the correction.',
    status: 'reviewed',
    contentSha256: 'f1dd507b6698a1a185a75a649124aa749b94fc5490c18ae8f14ff85c9b40b2ad',
    envelopeSha256: 'e44566816078ff54a4e196efac84de07047197ae48fd843b572858170ea3f155',
  },
  {
    id: 'hr-attendance-correction-review',
    topic: 'hr-clock-in-and-out',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'Who can correct an attendance record?',
    answer:
      'Employees can use “Report Missed Entry” to request a correction. An authorized reviewer can approve or reject the request in Time Clock → Corrections. Approval updates the attendance record.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/hr/time-clock/page.tsx',
      'apps/hr-service/src/time/time.controller.ts',
      'apps/hr-service/src/time/time.service.ts',
    ],
    applicability:
      'Corrections listing requires attendance read access and decisions require time correction approval access. Ask HR who holds those permissions.',
    status: 'reviewed',
    contentSha256: '010686659c4305244f6586de9f920e4795d362134f06e49a5c91ecef312a823a',
    envelopeSha256: '2fb9738dce2213c9afe252bd84d808eaead8e8bd10f9e392d4f87fdf5577ca14',
  },
  {
    id: 'accounting-account-types',
    topic: 'accounting-set-up-chart',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'What account types does WorkPhelo support?',
    answer:
      'In Chart of Accounts, the five account types are Asset, Liability, Equity, Revenue, and Expense. Classifications sit under an account type and can contain groups. When creating an account, choose a classification available under its type.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/accounting/panels/AddLeafAccountPanel.tsx',
      'apps/accounting-service/prisma/schema.prisma',
      'apps/accounting-service/src/ledger/accounting-master-data.service.ts',
    ],
    applicability:
      'Viewing the chart and creating or editing classifications and groups use separate Accounting permissions. Use your organization’s approved classification choices.',
    status: 'reviewed',
    contentSha256: '6b0b07fefd4fd7bbd9e6f39899f166c8fca445b05a0cdb8e1359068cb5fb4b6c',
    envelopeSha256: '3cabeadd426de23df1465797fe004c73bd108ed4a6eb9a44953bd68ce21faf51',
  },
  {
    id: 'accounting-cash-flow-categories',
    topic: 'accounting-set-up-chart',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'How do I assign cash-flow categories?',
    answer:
      'Open an account in Chart of Accounts and choose “Edit” if available. Set “Cash Flow Category (optional)” and save. An account setting overrides the group or classification default. If none applies, WorkPhelo uses a default based on the account type.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/chartsofaccounts/page.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/panels/EditLeafAccountPanel.tsx',
      'apps/accounting-service/src/ledger/reports.service.ts',
      'apps/accounting-service/src/ledger/accounts.controller.ts',
    ],
    applicability:
      'Requires account edit access. The organization’s accountant should determine the category.',
    status: 'reviewed',
    contentSha256: 'c6543a58bad071cf6cd74d2aa896a1bbc5a82b191d5eed09e468ab4a096a30a7',
    envelopeSha256: '91dfc32423eae176e7313c2a72e92e06074fab00dea09e0613ae050ca6b20551',
  },
  {
    id: 'accounting-opening-balances',
    topic: 'accounting-save-journal-draft',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'How do I set opening balances?',
    answer:
      'In Journal Entries, select “New Entry” and choose “Opening Balance Entry”. The form limits line selection to balance sheet accounts. Enter a balanced journal and submit it for review. An authorized user posts the draft in an open fiscal period.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/journalentry/new/page.tsx',
      'apps/accounting-service/prisma/schema.prisma',
      'apps/accounting-service/src/ledger/journals.controller.ts',
    ],
    applicability:
      'Use only figures supplied and reviewed by the accountant. Journal creation and posting have separate permissions.',
    status: 'reviewed',
    contentSha256: '5ef4f6538de45ed1ff4047aece79aff6b246dc2043305d31c8cbb5f14bfa1314',
    envelopeSha256: '3dc795b1a9b8a19d7ef71cdaffa368a9203e034599caeb21600e07a92d91c8d1',
  },
  {
    id: 'accounting-posted-manual-journal',
    topic: 'accounting-save-journal-draft',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'Can I edit or reverse a posted manual journal?',
    answer:
      'Open the journal in Journal Entries. Authorized users can use “Edit” for eligible posted manual journals in an open period. “Reverse” creates a linked reversal with a reason and a date in an open period, on or after the original date. For entries created by another record, use that source record’s workflow.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/accounting/panels/JournalDetailPanel.tsx',
      'apps/accounting-service/src/ledger/journals.service.ts',
      'apps/accounting-service/src/ledger/journals.controller.ts',
    ],
    applicability:
      'Editing a posted journal requires posting permission. Reversal requires journal reversal permission. A reversal journal cannot itself be reversed. Ask Accounting if an action is unavailable.',
    status: 'reviewed',
    contentSha256: '383fc0c23bdef6c6c0afd5b421f5d3d3672344256bb99e9e09da46e4018e28b7',
    envelopeSha256: '8a821f4686a79b8770b106346d66f7634f976baa5f0d172f97ee22ca540b7f2b',
  },
  {
    id: 'accounting-view-ledger-activity',
    topic: 'accounting-view-trial-balance',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'Where can I view an account’s ledger activity?',
    answer:
      'In Accounting → Chart of Accounts, open the account and choose “Ledger Activity”. Use that view to inspect the account’s posted activity. If it is unavailable, ask your administrator to check your ledger access.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/chartsofaccounts/page.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/GLAccountDetail.tsx',
      'apps/accounting-service/src/ledger/accounts.controller.ts',
    ],
    applicability:
      'Requires ledger view permission. Chat cannot load journal lines or disclose financial amounts.',
    status: 'reviewed',
    contentSha256: '27f1085ac86d037a97b57c0de37d632e5eb670704121ae467abf22cecd9e2047',
    envelopeSha256: 'b0adc69aecbf4d1a6ca4ffc619ab4c61e573b8ee63ee6b1355d9099cd0e0789f',
  },
  {
    id: 'accounting-record-customer-payment',
    topic: 'accounting-create-customer-invoice',
    catalogVersion: TRADE_GUIDANCE_VERSION,
    question: 'How do I record a customer payment?',
    answer:
      'In Accounting → Transactions, use “Receive Payment” on an eligible posted invoice with an outstanding amount. Enter the cash or bank account and payment details. This workflow records, posts and allocates the receipt to the invoice. Check the invoice and receipt status if any step fails.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/accounting/tables/TransactionsTable.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/panels/MakePaymentPanel.tsx',
      'apps/accounting-service/src/ledger/receivables.controller.ts',
      'apps/accounting-service/src/ledger/receivables.service.ts',
    ],
    applicability:
      'Requires Transactions view plus Receivables create, post and allocation access. Applies to a direct invoice settlement. Source payment requests follow their own workflow.',
    verification: {
      navigation: [
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/tables/TransactionsTable.tsx',
          'Receive Payment',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/panels/MakePaymentPanel.tsx',
          'await postSettlement.mutateAsync',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/panels/MakePaymentPanel.tsx',
          'await allocateSettlement.mutateAsync',
        ],
      ],
      permissions: [
        'TRANSACTIONS_VIEW',
        'RECEIVABLES_CREATE',
        'RECEIVABLES_POST',
        'RECEIVABLES_ALLOCATE',
      ],
    },
    status: 'reviewed',
    contentSha256: 'fe3a0195996aec5c386068f76e5ecfa11ccd95524c5c145911c507d80deb1de1',
    envelopeSha256: 'f9cce10e9931dfae6e95b3e4d08930c07e7785ca907cdb9e00295087452b1bfd',
  },
  {
    id: 'accounting-view-aged-receivables',
    topic: 'accounting-create-customer-invoice',
    catalogVersion: TRADE_GUIDANCE_VERSION,
    question: 'How do I see which customer invoices are outstanding?',
    answer:
      'In Accounting → Financial Reports, open “Aged Receivable”. Choose the as-at date and select “Generate”. The report shows outstanding posted customer invoices grouped by customer and currency, with aging based on the due date.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/financial-reports/page.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/AgingReportView.tsx',
      'apps/accounting-service/src/ledger/receivables.controller.ts',
      'apps/accounting-service/src/ledger/receivables.service.ts',
    ],
    applicability:
      'Requires Receivables view access. View figures within WorkPhelo. Draft invoices are excluded.',
    verification: {
      navigation: [
        [
          'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/financial-reports/page.tsx',
          'Aged Receivable',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/AgingReportView.tsx',
          'onGenerate={generate}',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/AgingReportView.tsx',
          'Due date',
        ],
      ],
      permissions: ['RECEIVABLES_VIEW'],
    },
    status: 'reviewed',
    contentSha256: 'a5f535936f723c0b542cc2a83ac330fcc23971cddefcd523a3faa352e8c32d4a',
    envelopeSha256: '5d494e733397c2e5737f66d8a54e3ac24ababd5f48a57ea761d0ebad55632d1c',
  },
  {
    id: 'accounting-record-supplier-payment',
    topic: 'accounting-create-supplier-bill',
    catalogVersion: TRADE_GUIDANCE_VERSION,
    question: 'How do I process a supplier payment?',
    answer:
      'In Accounting → Transactions, use “Make Payment” on an eligible posted bill with an outstanding amount. Enter the cash or bank account and payment details. WorkPhelo records, posts and allocates the payment to the bill. This records a payment in WorkPhelo. If any step fails, check the bill and payment status.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/accounting/tables/TransactionsTable.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/panels/MakePaymentPanel.tsx',
      'apps/accounting-service/src/ledger/payables.controller.ts',
      'apps/accounting-service/src/ledger/payables.service.ts',
    ],
    applicability:
      'Requires Transactions view plus Payables create, post and allocation access. This guidance is for recording a direct bill settlement and does not authorize a bank transfer.',
    verification: {
      navigation: [
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/tables/TransactionsTable.tsx',
          'Make Payment',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/panels/MakePaymentPanel.tsx',
          'await postSettlement.mutateAsync',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/panels/MakePaymentPanel.tsx',
          'await allocateSettlement.mutateAsync',
        ],
      ],
      permissions: ['TRANSACTIONS_VIEW', 'PAYABLES_CREATE', 'PAYABLES_POST', 'PAYABLES_ALLOCATE'],
    },
    status: 'reviewed',
    contentSha256: '3f538fd8758e6ecfedaaf8c522200a3252a6b1ddba924da30e539b4f8bfe7a84',
    envelopeSha256: 'd1b94e428a5211f45ff7cd1c8412664d482ce6e99c2017e1db6c48e63cc4fd93',
  },
  {
    id: 'accounting-view-aged-payables',
    topic: 'accounting-create-supplier-bill',
    catalogVersion: TRADE_GUIDANCE_VERSION,
    question: 'How can I view outstanding payables?',
    answer:
      'In Accounting → Financial Reports, open “Aged Payable”. Choose the as-at date and select “Generate”. The report shows outstanding posted bills grouped by supplier and currency, with aging based on the due date.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/financial-reports/page.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/AgingReportView.tsx',
      'apps/accounting-service/src/ledger/payables.controller.ts',
      'apps/accounting-service/src/ledger/payables.service.ts',
    ],
    applicability:
      'Requires Payables view access. View figures within WorkPhelo. Draft bills are excluded.',
    verification: {
      navigation: [
        [
          'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/financial-reports/page.tsx',
          'Aged Payable',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/AgingReportView.tsx',
          'onGenerate={generate}',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/AgingReportView.tsx',
          'Due date',
        ],
      ],
      permissions: ['PAYABLES_VIEW'],
    },
    status: 'reviewed',
    contentSha256: 'fda35ff1ad0dbc822731dfa1b637c7bd9d398e908a2c3d454e1c0fb807a1a065',
    envelopeSha256: '06ef18b13cbee9e435dd9a9b2a55e3e14579550d9741740285877894c7400643',
  },
];

export const contextualStarters: readonly Omit<FollowUp, 'topic'>[] = [
  {
    id: 'hr-log-own-timesheet',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'How do I log my time in Time Sheet?',
    answer:
      'In HR, open Time Sheet → Dashboard and select “Add Time”. Pick the date, project and activity, enter your time, then select “Save Time”. You need a linked employee profile and a project and activity available to you.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/hr/timesheet/AddTimePanel.tsx',
      'apps/hr-service/src/timesheet/time-entries.service.ts',
    ],
    applicability:
      'Requires HR Time Sheet access, a linked employee and an eligible project assignment. Ask your administrator if no project is available.',
    status: 'reviewed',
    contentSha256: 'a46d8682f49b68827cc0fa53c64163fee6f55daf54dc7894712fe43f82ffcf2d',
    envelopeSha256: '4fdee61cb8c2e7898aec42ccf7273ec705bbc6edb9255d1157c3f70857a0b032',
  },
  {
    id: 'hr-clock-in-and-out',
    catalogVersion: HR_TIME_GUIDANCE_VERSION,
    question: 'How do I clock in and clock out?',
    answer:
      'In HR, open “Time Clock” and select “My Time”. Choose “Clock In” to start an attendance session and confirm. When you finish, choose “Clock Out” and confirm.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/hr/time-clock/page.tsx',
      'apps/web/work-phelo-web/src/components/molecules/hr/time-clock/ClockBanner.tsx',
      'apps/hr-service/src/time/time.controller.ts',
    ],
    applicability:
      'Requires the HR time feature, a linked employee and permission to clock in and out. Ask HR if the action is blocked.',
    status: 'reviewed',
    contentSha256: '4e54caf671f660c88855297d5a7118ae77925a9a8d20b50d0a45f062a1096507',
    envelopeSha256: '2f8ea7ec5d0a39ac4f5b677f91f43142e490a1c8ca34bc3fd373a9a1aeb546ee',
  },
  {
    id: 'accounting-set-up-chart',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'How do I set up my Chart of Accounts?',
    answer:
      'In Accounting, open “Chart of Accounts”. Use “Templates” to preview a ready-made chart or open the custom import flow. You can also use “Create Account” to add accounts individually if you have the required access.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/chartsofaccounts/page.tsx',
      'apps/web/work-phelo-web/src/components/molecules/accounting/ChartOfAccountsToolbar.tsx',
      'apps/accounting-service/src/ledger/accounts.controller.ts',
    ],
    applicability:
      'Account creation needs accounts create access. Imports require the account, classification, and group permissions enforced by the bulk import endpoint. Ask your accounting administrator to review the setup.',
    status: 'reviewed',
    contentSha256: '10540e5a0a65d452afef17c893766825664ef448841723841b0d247ab7035d4a',
    envelopeSha256: '6db731dd6f40e09c591c60cd33e2bdd138846cdada5c3f3927983f39c9bf5042',
  },
  {
    id: 'accounting-save-journal-draft',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'How do I create a standard journal entry for review?',
    answer:
      'In Accounting → Journal Entries, select “New Entry” and choose “Standard”. Enter the details and at least two lines with equal debit and credit totals, then select “Submit for Review”. This creates a draft. Posting is a separate action for an authorized user in an open fiscal period.',
    sources: [
      'apps/web/work-phelo-web/src/app/[tenantSlug]/accounting/journalentry/new/page.tsx',
      'apps/accounting-service/src/ledger/journals.controller.ts',
      'apps/accounting-service/src/ledger/journals.service.ts',
    ],
    applicability:
      'Requires journal create access. Posting requires journal posting permission and an open fiscal period.',
    status: 'reviewed',
    contentSha256: '995646c6d671c45fc9dcf970c806d7e15b9f1f2f6bb09bf9a29d28f7e32e0cc4',
    envelopeSha256: '3cb5c32ed76f5d739c8981adf646d0c3922fe279673a1f5e7b722b0560052770',
  },
  {
    id: 'accounting-view-trial-balance',
    catalogVersion: ACCOUNTING_GUIDANCE_VERSION,
    question: 'How do I generate a trial balance?',
    answer:
      'In Accounting → Financial Reports, open “Trial Balance”. Pick an as-at date, choose whether to include zero balances, and select “Generate”. You can download the generated report as PDF or CSV.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/accounting/TrialBalanceView.tsx',
      'apps/accounting-service/src/ledger/reports.controller.ts',
      'apps/accounting-service/src/ledger/reports.service.ts',
    ],
    applicability:
      'Requires ledger view permission. Read the figures in WorkPhelo. Chat cannot access or verify balances.',
    status: 'reviewed',
    contentSha256: 'fbdd4826c5e930620079f9bd3ad86e8f497a023c6bde5a6f7c4e626c500cb01d',
    envelopeSha256: '15b227bc4ff3bd5c67d6cdfbb44dce13b0c2450f4d81c9872774565890c31ace',
  },
  {
    id: 'accounting-create-customer-invoice',
    catalogVersion: TRADE_GUIDANCE_VERSION,
    question: 'How do I create a customer invoice?',
    answer:
      'In the Accounting dashboard, open the Receivables panel and expand to “Invoices”. Select “New Invoice”, fill in the customer, transaction type and invoice details, then select “Save as Draft”. “Submit for Approval” also creates a draft. Posting is a separate action for an authorized user.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/accounting/AccountingKpiPanel.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/tables/AccountsReceivableTable.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/forms/NewInvoiceForm.tsx',
      'apps/accounting-service/src/ledger/receivables.controller.ts',
    ],
    applicability:
      'Applies to manually entered invoices. Viewing, creating and posting require separate Receivables permissions. Ask Accounting to confirm the transaction type.',
    verification: {
      navigation: [
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/AccountingKpiPanel.tsx',
          'accountsreceivable/invoices',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/tables/AccountsReceivableTable.tsx',
          'New Invoice',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/forms/NewInvoiceForm.tsx',
          'Save as Draft',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/forms/NewInvoiceForm.tsx',
          'Submit for Approval',
        ],
      ],
      permissions: ['RECEIVABLES_VIEW', 'RECEIVABLES_CREATE', 'RECEIVABLES_POST'],
    },
    status: 'reviewed',
    contentSha256: '747494d13809564f275f9b15fcca4b737d90103db2c63496584984d2dd61082d',
    envelopeSha256: '54a903565e97114e13b94debe46b88e71e855db1dc2e0eda6eac193c36dda6d0',
  },
  {
    id: 'accounting-create-supplier-bill',
    catalogVersion: TRADE_GUIDANCE_VERSION,
    question: 'How do I record a supplier bill?',
    answer:
      'In the Accounting dashboard, open the Payables panel and expand to “Bills”. Select “New Bill”, fill in the supplier, transaction type and bill details, then select “Save as Draft”. “Submit for Approval” also creates a draft. An authorized user opens the draft and selects “Post”.',
    sources: [
      'apps/web/work-phelo-web/src/components/organisms/accounting/AccountingKpiPanel.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/tables/BillsTable.tsx',
      'apps/web/work-phelo-web/src/components/organisms/accounting/forms/NewInvoiceForm.tsx',
      'apps/accounting-service/src/ledger/payables.controller.ts',
    ],
    applicability:
      'Applies to manually entered bills. Viewing, creating and posting require separate Payables permissions. The bill does not have a separate approved state.',
    verification: {
      navigation: [
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/AccountingKpiPanel.tsx',
          'expensesandpurchases/bills',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/tables/BillsTable.tsx',
          'New Bill',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/forms/NewInvoiceForm.tsx',
          'Save as Draft',
        ],
        [
          'apps/web/work-phelo-web/src/components/organisms/accounting/forms/NewInvoiceForm.tsx',
          'Submit for Approval',
        ],
      ],
      permissions: ['PAYABLES_VIEW', 'PAYABLES_CREATE', 'PAYABLES_POST'],
    },
    status: 'reviewed',
    contentSha256: '38b03d9c72626fec4f0fd5535399ea75425695f8d2fe899e17e742be43a38def',
    envelopeSha256: 'ee5788ee369d9681af9b8bb040fa50d2870fae750e456450ec0eed3787f5f206',
  },
];

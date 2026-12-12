/** Reviewed generic product behavior. Never populate this catalog from a tenant or a conversation. */
export const CONTEXTUAL_GUIDANCE_VERSION = 'workphelo-dev-contextual-guidance-v1';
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
] as const;

type TopicId = (typeof guidanceTopics)[number]['id'];
type FollowUp = Readonly<{
  id: string;
  topic: TopicId;
  catalogVersion?: typeof HR_LEAVE_GUIDANCE_VERSION;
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
];

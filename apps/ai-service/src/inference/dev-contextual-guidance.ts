/** Reviewed generic product behavior. Never populate this catalog from a tenant or a conversation. */
export const CONTEXTUAL_GUIDANCE_VERSION = 'workphelo-dev-contextual-guidance-v1';

export const guidanceTopics = [
  { id: 'getting-started', label: 'Getting started', module: 'Workspace' },
  { id: 'reset-workspace-password', label: 'Password reset', module: 'Auth' },
  {
    id: 'employee-records-and-access',
    label: 'Employee records and system access',
    module: 'HR and Auth',
  },
] as const;

type TopicId = (typeof guidanceTopics)[number]['id'];
type FollowUp = Readonly<{
  id: string;
  topic: TopicId;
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
];

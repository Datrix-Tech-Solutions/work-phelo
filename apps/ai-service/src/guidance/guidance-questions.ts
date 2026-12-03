type CanonicalQuestion = Readonly<{ id: string; question: string }>;

const questions: readonly CanonicalQuestion[] = [
  {
    id: 'demo-capabilities',
    question: 'What can this demo do?',
  },
  {
    id: 'getting-started',
    question: 'How do I get started with WorkPhelo?',
  },
  {
    id: 'employee-records-and-access',
    question: 'How are employee records different from user access?',
  },
  {
    id: 'conversation-privacy',
    question: 'Who can read my demo conversation?',
  },
  {
    id: 'reset-workspace-password',
    question: 'How do I reset my WorkPhelo password?',
  },
  {
    id: 'missing-module-access',
    question: 'Why can’t I see a WorkPhelo module or page?',
  },
  {
    id: 'hr-request-leave',
    question: 'How do I request leave for myself?',
  },
  {
    id: 'hr-review-leave-request',
    question: 'How do I approve or reject a leave request?',
  },
  {
    id: 'hr-add-employee-record',
    question: 'How do I add an employee record without sending an invitation?',
  },
  {
    id: 'hr-log-own-timesheet',
    question: 'How do I log my time in Time Sheet?',
  },
  {
    id: 'payroll-view-own-payslip',
    question: 'Where can I view and download my own payslip?',
  },
  {
    id: 'payroll-run-for-approval',
    question: 'How do I run payroll and send it for approval?',
  },
  {
    id: 'payroll-approve-month',
    question: 'How do I approve payroll for a month?',
  },
  {
    id: 'accounting-save-journal-draft',
    question: 'How do I create a standard journal entry for review?',
  },
  {
    id: 'accounting-view-trial-balance',
    question: 'How do I generate a trial balance?',
  },
  {
    id: 'accounting-view-aged-receivables',
    question: 'How do I see which customer invoices are outstanding?',
  },
];

export const IN_APP_GUIDANCE_QUESTIONS = Object.freeze({
  version: 'workphelo-in-app-guidance-catalog-v2',
  entries: Object.freeze(questions.map((entry) => Object.freeze(entry))),
});

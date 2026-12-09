import { buildApprovedGuidanceInput } from '../inference/approved-guidance-input';
import { PRODUCT_GUIDANCE_CATALOG } from '../inference/demo-guidance';
import {
  EXTERNAL_GUIDANCE_PURPOSE,
  PRODUCT_GUIDANCE_APPROVALS,
} from '../inference/product-guidance-approvals';
import { buildGuidancePublication, IN_APP_GUIDANCE_RELEASE } from './guidance-catalog';
import * as questions from './guidance-questions';

const empty = { version: null, entries: [] };
const canonical = questions.IN_APP_GUIDANCE_QUESTIONS;
const expectedQuestions = [
  ['demo-capabilities', 'What can this demo do?'],
  ['getting-started', 'How do I get started with WorkPhelo?'],
  ['employee-records-and-access', 'How are employee records different from user access?'],
  ['conversation-privacy', 'Who can read my demo conversation?'],
  ['reset-workspace-password', 'How do I reset my WorkPhelo password?'],
  ['missing-module-access', 'Why can’t I see a WorkPhelo module or page?'],
  ['hr-request-leave', 'How do I request leave for myself?'],
  ['hr-review-leave-request', 'How do I approve or reject a leave request?'],
  ['hr-add-employee-record', 'How do I add an employee record without sending an invitation?'],
  ['hr-log-own-timesheet', 'How do I log my time in Time Sheet?'],
  ['payroll-view-own-payslip', 'Where can I view and download my own payslip?'],
  ['payroll-run-for-approval', 'How do I run payroll and send it for approval?'],
  ['payroll-approve-month', 'How do I approve payroll for a month?'],
  ['accounting-save-journal-draft', 'How do I create a standard journal entry for review?'],
  ['accounting-view-trial-balance', 'How do I generate a trial balance?'],
  ['accounting-view-aged-receivables', 'How do I see which customer invoices are outstanding?'],
];
const expectedV3 = {
  version: 'workphelo-in-app-guidance-v3',
  entries: [
    {
      id: 'getting-started',
      question: 'How do I get started with WorkPhelo?',
      answer:
        'Open your organization’s WorkPhelo sign-in page and sign in with your WorkPhelo email and password. Use the workspace navigation to open the modules available to you. If you’re missing a module you need, ask your WorkPhelo administrator to check your access.',
    },
    {
      id: 'employee-records-and-access',
      question: 'How are employee records different from user access?',
      answer:
        'An employee record holds HR information. A WorkPhelo user account provides sign-in access. Adding an employee record, even with a work email, does not grant that access. If you have permission to invite users, you can select “Give this employee system access” when adding the employee to request system access and a setup invitation. For changes to existing access, contact your WorkPhelo administrator.',
    },
    {
      id: 'reset-workspace-password',
      question: 'How do I reset my WorkPhelo password?',
      answer:
        'On your organization’s sign-in page, select “Forgot your Password?”. Enter the email address you use for that workspace and select “Send Reset Link”. If the email arrives, open the link, enter and confirm your new password, and select “Update Password”. If the email does not arrive, check your spam folder and confirm you are using the right workspace and email address. If the link has expired, request a new one.',
    },
    {
      id: 'hr-request-leave',
      question: 'How do I request leave for myself?',
      answer:
        'From your HR home dashboard, select “Request Leave”. Choose a leave type available to you and enter the start and end dates. Select “Submit Request”, then open “My Leave” to check the status after a successful submission. If your leave type requires a supporting document, contact HR for help before submitting.',
    },
  ],
};
const release = {
  ...IN_APP_GUIDANCE_RELEASE,
  version: 'workphelo-in-app-guidance-v1',
  entries: IN_APP_GUIDANCE_RELEASE.entries.map(({ id }) => ({
    id,
    status: 'draft' as const,
    answer: null,
  })),
};
const version = 'workphelo-in-app-guidance-v2';
const [first, second, third, fourth, ...drafts] = release.entries;

function replaceFirst(record: unknown) {
  return { ...release, entries: [record, ...release.entries.slice(1)] };
}

describe('in-app Product Guidance publication', () => {
  afterEach(() => jest.restoreAllMocks());

  it('preserves the original canonical questions and appends twelve in approved order', () => {
    expect(canonical.version).toBe('workphelo-in-app-guidance-catalog-v2');
    expect(canonical.entries.map(({ id, question }) => [id, question])).toStrictEqual(
      expectedQuestions,
    );
    expect(
      PRODUCT_GUIDANCE_CATALOG.entries.map(({ id, question }) => [id, question]),
    ).toStrictEqual(expectedQuestions.slice(0, 4));
  });

  it('serves the exact public v3 bytes and keeps the other twelve entries in draft', () => {
    const demoAnswers = new Set(PRODUCT_GUIDANCE_CATALOG.entries.map(({ answer }) => answer));
    expect(IN_APP_GUIDANCE_RELEASE.entries.map(({ id, status }) => [id, status])).toStrictEqual([
      ['demo-capabilities', 'draft'],
      ['getting-started', 'published'],
      ['employee-records-and-access', 'published'],
      ['conversation-privacy', 'draft'],
      ['reset-workspace-password', 'published'],
      ['missing-module-access', 'draft'],
      ['hr-request-leave', 'published'],
      ...expectedQuestions.slice(7).map(([id]) => [id, 'draft']),
    ]);
    expect(IN_APP_GUIDANCE_RELEASE.sourceCatalogVersion).toBe(canonical.version);
    expect(IN_APP_GUIDANCE_RELEASE.entries[0].answer).toBe(
      'Product Guidance lets you choose from a short list of WorkPhelo questions and read a prepared answer. The panel cannot look up or change business records.',
    );
    expect(IN_APP_GUIDANCE_RELEASE.entries[3].answer).toBe(
      'This Product Guidance panel displays prepared answers and does not create or save a conversation. There is no chat history from this panel.',
    );
    for (const entry of IN_APP_GUIDANCE_RELEASE.entries) {
      expect(typeof entry.answer).toBe('string');
      expect(entry.answer).toBeTruthy();
      expect(demoAnswers.has(entry.answer ?? '')).toBe(false);
    }
    const publication = buildGuidancePublication(IN_APP_GUIDANCE_RELEASE);
    expect(publication).toStrictEqual(expectedV3);
    expect(JSON.stringify(publication)).toBe(JSON.stringify(expectedV3));
    expect(Buffer.byteLength(JSON.stringify(publication), 'utf8')).toBe(1_860);
  });

  it('returns an empty publication when every entry is a draft', () => {
    expect(buildGuidancePublication(release)).toStrictEqual(empty);
  });

  it('publishes independently in canonical order with only public fields', () => {
    const entries = [
      { ...drafts[0], status: 'published', answer: 'Reviewed password reset guidance.' },
      { ...third, status: 'published', answer: 'Reviewed HR guidance.' },
      fourth,
      { ...first, status: 'published', answer: 'Reviewed panel guidance.' },
      { ...second, answer: null },
      ...drafts.slice(1),
    ];
    const publication = buildGuidancePublication({ ...release, version, entries });
    expect(publication).toStrictEqual({
      version,
      entries: [
        { id: first.id, question: 'What can this demo do?', answer: 'Reviewed panel guidance.' },
        {
          id: third.id,
          question: 'How are employee records different from user access?',
          answer: 'Reviewed HR guidance.',
        },
        {
          id: 'reset-workspace-password',
          question: 'How do I reset my WorkPhelo password?',
          answer: 'Reviewed password reset guidance.',
        },
      ],
    });
    expect(Object.isFrozen(publication)).toBe(true);
    expect(Object.isFrozen(publication?.entries)).toBe(true);
    expect(Object.isFrozen(publication?.entries[0])).toBe(true);
  });

  it('honors withdrawals in later releases and returns the empty contract after the last withdrawal', () => {
    const published = { ...first, status: 'published', answer: 'Reviewed panel guidance.' };
    const withdrawn = { ...first, status: 'withdrawn', answer: null };
    const stillPublished = { ...second, status: 'published', answer: 'Reviewed sign-in guidance.' };
    const publishedRelease = {
      ...release,
      version,
      entries: [published, stillPublished, third, fourth, ...drafts],
    };
    const withdrawalRelease = {
      ...publishedRelease,
      version: 'workphelo-in-app-guidance-v3',
      entries: [withdrawn, stillPublished, third, fourth, ...drafts],
    };
    expect(buildGuidancePublication(publishedRelease)?.entries.map(({ id }) => id)).toStrictEqual([
      first.id,
      second.id,
    ]);
    expect(buildGuidancePublication(withdrawalRelease)).toStrictEqual({
      version: 'workphelo-in-app-guidance-v3',
      entries: [
        {
          id: second.id,
          question: 'How do I get started with WorkPhelo?',
          answer: stillPublished.answer,
        },
      ],
    });
    expect(
      buildGuidancePublication({
        ...withdrawalRelease,
        version: 'workphelo-in-app-guidance-v4',
        entries: [
          withdrawn,
          { ...second, status: 'withdrawn', answer: null },
          third,
          fourth,
          ...drafts,
        ],
      }),
    ).toStrictEqual(empty);
  });

  it('publishes the in-app getting-started answer while its external record is pending', () => {
    expect(buildGuidancePublication(IN_APP_GUIDANCE_RELEASE)).toStrictEqual(expectedV3);
    const inApp = expectedV3.entries.find(({ id }) => id === 'getting-started')!;
    const external = PRODUCT_GUIDANCE_CATALOG.entries.find(({ id }) => id === inApp.id)!;
    expect(external.question).toBe(inApp.question);
    expect(external.answer).not.toBe(inApp.answer);
    expect(
      PRODUCT_GUIDANCE_APPROVALS.find(({ entryId }) => entryId === inApp.id)?.decisions,
    ).toStrictEqual([{ status: 'pending' }]);
    for (const entry of canonical.entries)
      expect(buildApprovedGuidanceInput(entry.question)).toBeUndefined();
    expect(PRODUCT_GUIDANCE_APPROVALS.map(({ decisions }) => decisions)).toStrictEqual(
      PRODUCT_GUIDANCE_CATALOG.entries.map(() => [{ status: 'pending' }]),
    );
  });

  it.each([
    ['extra release field', { reviewer: 'unexpected' }],
    ['invalid version', { version: 'v2' }],
    ['noncanonical version', { version: 'workphelo-in-app-guidance-v02' }],
    ['external source version', { sourceCatalogVersion: 'workphelo-product-guidance-v1' }],
    [
      'stale in-app source version',
      { sourceCatalogVersion: 'workphelo-in-app-guidance-catalog-v1' },
    ],
    ['wrong purpose', { purpose: EXTERNAL_GUIDANCE_PURPOSE }],
    ['missing records', { entries: release.entries.slice(1) }],
    ['extra records', { entries: [...release.entries, first] }],
    ['duplicate ID', { entries: [second, ...release.entries.slice(1)] }],
  ])('rejects a release with %s', (_reason, change) => {
    expect(buildGuidancePublication({ ...release, ...change })).toBeUndefined();
  });

  it.each([
    ['unknown ID', { ...first, id: 'another-question' }],
    ['unexpected question field', { ...first, question: 'A different question?' }],
    ['legacy approval metadata', { ...first, decisions: [{ status: 'approved' }] }],
    ['unsupported status', { ...first, status: 'approved' }],
    ['missing answer property', { id: first.id, status: 'published' }],
    ['null published answer', { ...first, status: 'published', answer: null }],
    ['blank published answer', { ...first, status: 'published', answer: ' \n' }],
    ['invalid Unicode', { ...first, status: 'published', answer: '\ud800' }],
    ['withdrawn text', { ...first, status: 'withdrawn', answer: 'Do not serve this.' }],
    ['invalid draft answer', { ...first, answer: 123 }],
    ['overlong draft answer', { ...first, answer: '€'.repeat(342) }],
    ['overlong published answer', { ...first, status: 'published', answer: '€'.repeat(342) }],
  ])('rejects the entire release with %s', (_reason, entry) => {
    expect(buildGuidancePublication(replaceFirst(entry))).toBeUndefined();
  });

  it.each([
    ['extra catalog field', { purpose: 'unexpected' }],
    ['malformed version', { version: 'workphelo-in-app-guidance-catalog-v02' }],
    ['different source version', { version: 'workphelo-in-app-guidance-catalog-v3' }],
    ['empty catalog', { entries: [] }],
  ])('rejects the release for a canonical catalog with %s', (_reason, change) => {
    const source: { IN_APP_GUIDANCE_QUESTIONS: unknown } = questions;
    jest.replaceProperty(source, 'IN_APP_GUIDANCE_QUESTIONS', { ...canonical, ...change });
    expect(buildGuidancePublication(IN_APP_GUIDANCE_RELEASE)).toBeUndefined();
  });

  it.each([
    ['duplicate ID', { id: canonical.entries[1].id, question: 'A different question?' }],
    ['duplicate question', { question: canonical.entries[1].question }],
    ['invalid ID', { id: 'Invalid ID' }],
    ['overlong ID', { id: 'a'.repeat(65) }],
    ['blank question', { question: ' \n' }],
    ['invalid Unicode', { question: '\ud800' }],
    ['overlong UTF-8 question', { question: '€'.repeat(86) }],
    ['unexpected canonical field', { answer: 'Unexpected.' }],
  ])('rejects the release for a canonical question with %s', (_reason, change) => {
    const last = canonical.entries[canonical.entries.length - 1];
    jest.replaceProperty(questions, 'IN_APP_GUIDANCE_QUESTIONS', {
      ...canonical,
      entries: [...canonical.entries.slice(0, -1), { ...last, ...change }],
    });
    expect(buildGuidancePublication(IN_APP_GUIDANCE_RELEASE)).toBeUndefined();
  });

  it('accepts a canonical ID and question at their byte ceilings', () => {
    const id = 'a'.repeat(64);
    const question = '🙂'.repeat(64);
    jest.replaceProperty(questions, 'IN_APP_GUIDANCE_QUESTIONS', {
      ...canonical,
      entries: [{ id, question }, ...canonical.entries.slice(1)],
    });
    expect(
      buildGuidancePublication(replaceFirst({ id, status: 'published', answer: 'In bounds.' }))
        ?.entries,
    ).toStrictEqual([{ id, question, answer: 'In bounds.' }]);
  });

  it('enforces the UTF-8 answer ceiling', () => {
    const answer = '€'.repeat(341) + 'a';
    expect(
      buildGuidancePublication(replaceFirst({ ...first, status: 'published', answer }))?.entries[0]
        .answer,
    ).toBe(answer);
  });

  it('enforces the four-entry ceiling even for a small serialized response', () => {
    const publicationWith = (count: number) =>
      buildGuidancePublication({
        ...release,
        entries: release.entries.map((entry, index) =>
          index < count ? { ...entry, status: 'published', answer: 'Short answer.' } : entry,
        ),
      });
    expect(publicationWith(4)?.entries).toHaveLength(4);
    expect(publicationWith(5)).toBeUndefined();
  });

  it('enforces the 8,192-byte serialized ceiling with four answers and JSON escaping', () => {
    const publicationWith = (answers: readonly string[]) =>
      buildGuidancePublication({
        ...release,
        entries: release.entries.map((entry, index) =>
          index < answers.length
            ? { ...entry, status: 'published', answer: answers[index] }
            : entry,
        ),
      });
    const overhead = Buffer.byteLength(JSON.stringify(publicationWith(['x', 'x', 'x', 'x']))) - 4;
    const longAnswer = '\\'.repeat(1_024);
    const remaining = 8_192 - overhead - 3 * 2 * longAnswer.length;
    const lastAnswer = '\\'.repeat(Math.floor(remaining / 2)) + 'a'.repeat(remaining % 2);
    const answers = [longAnswer, longAnswer, longAnswer, lastAnswer];
    expect(Buffer.byteLength(JSON.stringify(publicationWith(answers)))).toBe(8_192);
    expect(publicationWith([...answers.slice(0, 3), lastAnswer + 'a'])).toBeUndefined();
  });
});

import { PRODUCT_GUIDANCE_CATALOG } from '../inference/demo-guidance';

const purpose = 'in-app-product-guidance';
const maxAnswerBytes = 1_024;
const maxPublicationBytes = 8_192;
const canonicalIds = new Set(PRODUCT_GUIDANCE_CATALOG.entries.map(({ id }) => id));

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
];

export const IN_APP_GUIDANCE_RELEASE: Release = Object.freeze({
  version: 'workphelo-in-app-guidance-v2',
  sourceCatalogVersion: 'workphelo-product-guidance-v1',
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

function validAnswer(answer: unknown): answer is string {
  return (
    typeof answer === 'string' &&
    answer.length <= maxAnswerBytes &&
    answer.trim().length > 0 &&
    Buffer.byteLength(answer, 'utf8') <= maxAnswerBytes &&
    Buffer.from(answer, 'utf8').toString('utf8') === answer
  );
}

export function buildGuidancePublication(release: unknown): Publication | undefined {
  const source = PRODUCT_GUIDANCE_CATALOG;
  if (
    !hasKeys(release, ['version', 'sourceCatalogVersion', 'purpose', 'entries']) ||
    typeof release.version !== 'string' ||
    !/^workphelo-in-app-guidance-v[1-9]\d{0,8}$/.test(release.version) ||
    release.sourceCatalogVersion !== source.version ||
    release.purpose !== purpose ||
    !Array.isArray(release.entries) ||
    release.entries.length !== source.entries.length
  )
    return undefined;

  const records = new Map<string, string | null>();
  for (const entry of release.entries as readonly unknown[]) {
    if (
      !hasKeys(entry, ['id', 'status', 'answer']) ||
      typeof entry.id !== 'string' ||
      !canonicalIds.has(entry.id) ||
      records.has(entry.id)
    )
      return undefined;

    switch (entry.status) {
      case 'draft':
        if (entry.answer !== null && !validAnswer(entry.answer)) return undefined;
        records.set(entry.id, null);
        break;
      case 'published':
        if (!validAnswer(entry.answer)) return undefined;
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
  for (const { id, question } of source.entries) {
    const answer = records.get(id);
    if (typeof answer === 'string') entries.push(Object.freeze({ id, question, answer }));
  }
  const publication = Object.freeze({
    version: entries.length ? release.version : null,
    entries: Object.freeze(entries),
  });
  if (Buffer.byteLength(JSON.stringify(publication), 'utf8') <= maxPublicationBytes)
    return publication;
}

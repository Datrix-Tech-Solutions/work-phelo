import { buildGuidancePublication, IN_APP_GUIDANCE_RELEASE } from './guidance-catalog';

const maxIdBytes = 64;
const maxQuestionBytes = 256;
const maxResultBytes = 8_192;

export type GuidanceLookup =
  | Readonly<{ by: 'id'; value: string }>
  | Readonly<{ by: 'question'; value: string }>;

export type GuidanceLookupResult =
  | Readonly<{
      status: 'matched';
      answer: string;
      source: Readonly<{ id: string; question: string; releaseVersion: string }>;
    }>
  | Readonly<{ status: 'invalid_input' }>
  | Readonly<{ status: 'no_match' }>
  | Readonly<{ status: 'ambiguous' }>
  | Readonly<{ status: 'unavailable' }>;

function readSelector(input: unknown): GuidanceLookup | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  try {
    if (Object.getPrototypeOf(input) !== Object.prototype || Reflect.ownKeys(input).length !== 2)
      return undefined;
    const mode = Object.getOwnPropertyDescriptor(input, 'by');
    const query = Object.getOwnPropertyDescriptor(input, 'value');
    if (!mode || !query || !Object.hasOwn(mode, 'value') || !Object.hasOwn(query, 'value'))
      return undefined;

    const by: unknown = mode.value;
    const value: unknown = query.value;
    if (typeof value !== 'string') return undefined;
    if (by === 'id' && value.length <= maxIdBytes && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))
      return { by, value };
    if (by === 'question' && value.length <= maxQuestionBytes && value.trim().length > 0) {
      const bytes = Buffer.from(value, 'utf8');
      if (bytes.length <= maxQuestionBytes && bytes.toString('utf8') === value)
        return { by, value };
    }
  } catch {
    // Unreadable selector objects are invalid, including revoked proxies.
    return undefined;
  }
  return undefined;
}

/** Internal lookup. Any future request-facing caller must enforce trusted eligibility first. */
export function lookupPublishedGuidance(input: unknown): GuidanceLookupResult {
  const selector = readSelector(input);
  if (!selector) return { status: 'invalid_input' };

  let publication: ReturnType<typeof buildGuidancePublication>;
  try {
    publication = buildGuidancePublication(IN_APP_GUIDANCE_RELEASE);
  } catch {
    return { status: 'unavailable' };
  }
  if (!publication) return { status: 'unavailable' };

  const matches = publication.entries.filter((entry) => entry[selector.by] === selector.value);
  if (matches.length === 0) return { status: 'no_match' };
  if (matches.length > 1) return { status: 'ambiguous' };

  const [entry] = matches;
  if (!publication.version) return { status: 'unavailable' };
  const result = {
    status: 'matched' as const,
    answer: entry.answer,
    source: { id: entry.id, question: entry.question, releaseVersion: publication.version },
  };
  return Buffer.byteLength(JSON.stringify(result), 'utf8') <= maxResultBytes
    ? result
    : { status: 'unavailable' };
}

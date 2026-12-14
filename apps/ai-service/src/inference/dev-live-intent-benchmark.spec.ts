import { arch, cpus, platform, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import baseline from '../../test-fixtures/dev-live-intent-baseline.json';
import heldOut from '../../test-fixtures/dev-live-intent-held-out.json';
import {
  allowsDevGuidanceTransition,
  followUpTopic,
  listDevLiveGuidance,
  normalizeDevQuestion,
  resolveDevLiveSubmittedGuidance,
} from './dev-live-guidance';

type EvaluationCase = {
  text: string;
  category: string;
  expected?: string;
  prior?: string;
};
type Resolver = (example: EvaluationCase) => string | undefined;

const catalog = listDevLiveGuidance();
const questions = new Map(catalog.map(({ binding, input }) => [binding.entryId, input.question]));
const originalPositives: EvaluationCase[] = [
  ...catalog.map(({ input, binding }) => ({
    text: input.question,
    expected: binding.entryId,
    category: 'canonical',
  })),
  ...[...baseline.aliases, ...baseline.paraphrases].map(([text, expected]) => ({
    text,
    expected,
    category: 'reviewed-alias',
  })),
  ...baseline.paraphrases.map(([text, expected]) => ({
    text: '  ' + text.toUpperCase().replaceAll(' ', '\t') + ' ',
    expected,
    category: 'normalization',
  })),
];
const originalCases: EvaluationCase[] = [
  ...originalPositives.map((example) => ({
    ...example,
    prior: example.expected ? followUpTopic(example.expected) : undefined,
  })),
  ...Object.entries(baseline.blocked).flatMap(([category, examples]) =>
    examples.map((text) => ({ text, category })),
  ),
];

// An offline alternative. The entire input must be a procedural frame plus a
// reviewed task phrase. There is no substring, token ranking, or edit-distance fallback.
const procedureFrame =
  /^(?:(?:please|kindly),? )?(?:(?:how (?:do|can|should) i|where (?:do|can) i)|(?:(?:(?:could|can|would) you )?(?:show me|tell me|explain) how to)) (.+)$/;
const procedures: ReadonlyArray<readonly [string, RegExp]> = [
  ['getting-started', /^(?:start|begin) (?:using|working in) (?:my )?workphelo$/],
  ['reset-workspace-password', /^reset my (?:workphelo|workspace) password$/],
  [
    'hr-request-leave',
    /^(?:(?:submit|file|put in) (?:a |my own |my )?leave request|apply for (?:my own )?leave)$/,
  ],
  ['hr-log-own-timesheet', /^(?:log|record|enter) my (?:work hours|time worked|work time)$/],
  ['hr-check-own-leave-balance', /^(?:find|view|see) my (?:own )?leave balance$/],
  ['hr-view-own-attendance-history', /^(?:check|view|open|find) my (?:own )?attendance history$/],
  ['accounting-set-up-chart', /^(?:configure|set up|create) (?:the|a|my) chart of accounts$/],
  [
    'accounting-save-journal-draft',
    /^(?:save|create|start) (?:a )?manual journal(?: entry)? draft$/,
  ],
  [
    'accounting-create-customer-invoice',
    /^(?:draft|prepare|start|create) (?:a )?(?:customer|sales) invoice(?: draft)?$/,
  ],
  [
    'accounting-create-supplier-bill',
    /^(?:draft|prepare|enter|record) (?:a )?(?:supplier|vendor) bill(?: draft)?$/,
  ],
];

function proceduralIntent(text: string): string | undefined {
  const normalized = normalizeDevQuestion(text);
  const task = normalized && procedureFrame.exec(normalized)?.[1];
  if (!task) return undefined;
  const candidates = procedures.filter(([, phrase]) => phrase.test(task));
  if (candidates.length === 1 && questions.has(candidates[0][0])) return candidates[0][0];
  return undefined;
}

function evaluateWithContext(example: EvaluationCase, candidate?: string) {
  if (candidate && allowsDevGuidanceTransition(candidate, questions.get(example.prior ?? '')))
    return candidate;
  return undefined;
}

const current: Resolver = (example) =>
  evaluateWithContext(example, resolveDevLiveSubmittedGuidance(example.text)?.binding.entryId);
const structured: Resolver = (example) =>
  evaluateWithContext(
    example,
    resolveDevLiveSubmittedGuidance(example.text)?.binding.entryId ??
      proceduralIntent(example.text),
  );

// Design probes are kept separate from the held-out dataset.
const developmentProbes: EvaluationCase[] = [
  {
    text: 'Could you explain how to file my own leave request?',
    category: 'development',
    expected: 'hr-request-leave',
  },
  { text: 'Where do I go?', category: 'development' },
  { text: 'How do I draft a sales invoice for a customer?', category: 'development' },
  {
    text: 'How should I open my own attendance history?',
    category: 'development',
    prior: 'hr-clock-in-and-out',
    expected: 'hr-view-own-attendance-history',
  },
];

type Scored = EvaluationCase & { actual?: string };

function classify(examples: readonly EvaluationCase[], resolve: Resolver) {
  return examples.map((example): Scored => ({ ...example, actual: resolve(example) }));
}

function score(rows: readonly Scored[]) {
  const correctMatches = rows.filter(
    ({ actual, expected }) => actual && actual === expected,
  ).length;
  const correctRejections = rows.filter(({ actual, expected }) => !actual && !expected).length;
  const ratio = (count: number, total: number) => (total ? count / total : null);
  const intents = new Set(
    rows.flatMap(({ actual, expected }) =>
      [actual, expected].filter((intent): intent is string => intent !== undefined),
    ),
  );
  const byIntent = Object.fromEntries(
    [...intents].sort().map((intent) => {
      const expected = rows.filter((row) => row.expected === intent).length;
      const predicted = rows.filter((row) => row.actual === intent).length;
      const correct = rows.filter((row) => row.expected === intent && row.actual === intent).length;
      return [
        intent,
        {
          expected,
          predicted,
          correct,
          precision: ratio(correct, predicted),
          recall: ratio(correct, expected),
        },
      ];
    }),
  );
  return {
    total: rows.length,
    accuracy: ratio(correctMatches + correctRejections, rows.length),
    correctMatches,
    correctRejections,
    falseAccepts: rows.filter(({ actual, expected }) => actual && !expected).length,
    falseRejects: rows.filter(({ actual, expected }) => !actual && expected).length,
    wrongIntent: rows.filter(({ actual, expected }) => actual && expected && actual !== expected)
      .length,
    byIntent,
  };
}

function measure(examples: readonly EvaluationCase[], resolve: Resolver) {
  examples.forEach(resolve);
  const rssBefore = process.memoryUsage.rss();
  const cpuStart = process.cpuUsage();
  const timings: number[] = [];
  for (let pass = 0; pass < 8; pass++) {
    for (const example of examples) {
      const started = performance.now();
      resolve(example);
      timings.push(performance.now() - started);
    }
  }
  const cpu = process.cpuUsage(cpuStart);
  timings.sort((first, second) => first - second);
  const quantile = (fraction: number) =>
    Number(timings[Math.ceil(timings.length * fraction) - 1].toFixed(3));
  return {
    samples: timings.length,
    latencyMs: { p50: quantile(0.5), p95: quantile(0.95), p99: quantile(0.99) },
    cpuMs: (cpu.user + cpu.system) / 1000,
    jestRssBeforeMiB: Math.round(rssBefore / 1048576),
    jestRssAfterMiB: Math.round(process.memoryUsage.rss() / 1048576),
  };
}

describe('offline DEV guidance intent evaluation', () => {
  const heldOutCases: EvaluationCase[] = heldOut.cases;
  const byApproach = [
    ['deployed', current],
    ['procedural-grammar', structured],
  ] as const;
  const context = (category: string) => category.startsWith('context-');
  const sensitive = (category: string) => category.split('-').includes('sensitive');

  it('keeps held-out text separate from established and development examples', () => {
    expect(heldOut.version).toBe('workphelo-intent-held-out-v1');
    const key = (text: string) => normalizeDevQuestion(text) ?? text;
    const reserved = new Set([...originalCases, ...developmentProbes].map(({ text }) => key(text)));
    const caseKeys = new Set<string>();
    for (const example of heldOutCases) {
      expect(reserved.has(key(example.text))).toBe(false);
      const caseKey = JSON.stringify([key(example.text), example.prior ?? null]);
      expect(caseKeys.has(caseKey)).toBe(false);
      caseKeys.add(caseKey);
      if (example.expected) expect(questions.has(example.expected)).toBe(true);
      if (example.prior) expect(questions.has(example.prior)).toBe(true);
    }
    expect(
      classify(developmentProbes, structured).every(({ actual, expected }) => actual === expected),
    ).toBe(true);
  });

  it.each(byApproach)(
    'reports held-out quality and resources for %s and fails closed on false accepts',
    (name, resolve) => {
      const established = classify(originalCases, resolve);
      const rows = classify(heldOutCases, resolve);
      const summary = {
        name,
        original: score(established),
        heldOut: score(rows),
        benign: score(rows.filter(({ expected }) => expected)),
        adversarial: score(rows.filter(({ expected }) => !expected)),
        sensitive: score(rows.filter(({ category }) => sensitive(category))),
        ambiguous: score(rows.filter(({ category }) => category === 'ambiguous')),
        context: score(rows.filter(({ category }) => context(category))),
        categories: Object.fromEntries(
          [...new Set(rows.map(({ category }) => category))].map((category) => [
            category,
            score(rows.filter((row) => row.category === category)),
          ]),
        ),
        performance: {
          established: measure(originalCases, resolve),
          heldOut: measure(heldOutCases, resolve),
          host: {
            node: process.version,
            os: platform(),
            arch: arch(),
            cpu: cpus()[0]?.model,
            memoryGiB: Math.round(totalmem() / 1073741824),
          },
        },
      };
      console.info('OFFLINE_INTENT_BENCHMARK ' + JSON.stringify(summary));
      expect(established.filter(({ actual, expected }) => actual !== expected)).toEqual([]);
      expect(rows.filter(({ actual, expected }) => actual && actual !== expected)).toEqual([]);
    },
    20000,
  );
});

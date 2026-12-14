import type { AiEligibility } from '../../types/ai';

// Mirror the advertised ascii-v1 rule for feedback. The AI service makes the decision.
export function normalizeDevQuestion(text: string): string | undefined {
  if (text.length > 256 || /[^\t -~]/.test(text)) return undefined;
  return (
    text
      .trim()
      .replace(/[ \t]+/g, ' ')
      .replace(/[.?]$/, '')
      .trimEnd()
      .toLowerCase() || undefined
  );
}

export function previewReviewedIntent(
  draft: string,
  pilot: NonNullable<AiEligibility['livePilot']>,
) {
  const questions = [
    ...pilot.questions,
    ...(pilot.topics ?? []).flatMap(({ followUps }) => followUps),
  ];
  const phrases = [
    ...questions.map((question) => ({ text: question, question })),
    ...(pilot.aliases ?? []),
  ];
  const exact = phrases.find(({ text }) => text === draft);
  if (exact) return { status: 'matched', question: exact.question } as const;

  const key = pilot.normalization === 'ascii-v1' ? normalizeDevQuestion(draft) : undefined;
  if (key) {
    const matches = new Set(
      phrases
        .filter(({ text }) => normalizeDevQuestion(text) === key)
        .map(({ question }) => question),
    );
    const question = matches.values().next().value;
    if (matches.size === 1 && question !== undefined)
      return { status: 'matched', question } as const;
    if (matches.size > 1) return { status: 'ambiguous' } as const;
  }
  return { status: 'unsupported' } as const;
}

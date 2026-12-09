'use client';

import { useState, type ChangeEvent } from 'react';
import { Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { Button } from '@/components/atoms/Button';
import { CreatableSearchSelect } from '@/components/atoms/CreatableSearchSelect';
import { Input } from '@/components/atoms/Input';
import { SearchSelect } from '@/components/atoms/SearchSelect';
import { cardClass, cn } from '@/lib/utils';
import { formatDate, formatTime } from '@/lib/formatters';
import type {
  InterviewerNotes,
  InterviewNotes,
  InterviewQuestion,
  InterviewRecommendation,
} from '@/types/recruitment';

const RECOMMENDATIONS: { value: InterviewRecommendation; label: string }[] = [
  { value: 'PROCEED', label: 'Proceed to next stage' },
  { value: 'HOLD', label: 'Hold' },
  { value: 'REJECT', label: 'Reject' },
];

/** The questions the interviewer asked, each with the candidate's answer or a remark. */
function QuestionsAsked({
  questions,
  canEdit,
  options,
  onChange,
}: {
  questions: InterviewQuestion[];
  /** Questions already asked for this job opening. */
  options: string[];
  canEdit: boolean;
  onChange: (next: InterviewQuestion[]) => void;
}) {
  /** Only one question is open for editing; the rest collapse to a single line. */
  const [openId, setOpenId] = useState<string | null>(null);

  const add = () => {
    const id = `q-${Date.now()}-${questions.length}`;
    onChange([...questions, { id, question: '', answer: '' }]);
    setOpenId(id);
  };
  const remove = (id: string) => onChange(questions.filter((x) => x.id !== id));
  /** Bank plus anything typed in this interview, minus questions already picked in other rows. */
  const optionsFor = (rowId: string) => {
    const taken = new Set(questions.filter((q) => q.id !== rowId).map((q) => q.question));
    return [...new Set([...options, ...questions.map((q) => q.question.trim()).filter(Boolean)])]
      .filter((text) => !taken.has(text))
      .map((text) => ({ value: text, label: text }));
  };
  const update = (id: string, patch: Partial<InterviewQuestion>) =>
    onChange(questions.map((q) => (q.id === id ? { ...q, ...patch } : q)));

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between pb-1">
        <span className="text-sm font-bold text-gray-900">
          Questions asked
          {questions.length > 0 && (
            <span className="ml-1.5 font-medium text-gray-400">{questions.length}</span>
          )}
        </span>
        {canEdit && (
          <Button variant="outline" size="sm" onClick={add}>
            <Plus size={14} /> Add question
          </Button>
        )}
      </div>

      {questions.length === 0 && (
        <p className="py-2 text-sm text-gray-400">
          {canEdit ? 'No questions yet. Pick or type the ones you ask.' : 'No questions recorded.'}
        </p>
      )}

      <ul className="divide-y divide-gray-100">
        {questions.map((q, i) => (
          <li key={q.id} className="flex items-start gap-2 py-2.5">
            <span className="w-4 shrink-0 pt-px text-xs font-semibold text-gray-400">{i + 1}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              {canEdit && openId !== q.id ? (
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-sm">
                    <span className="font-semibold text-gray-900">
                      {q.question || 'Untitled question'}
                    </span>
                    {q.answer && <span className="text-gray-500"> · {q.answer}</span>}
                  </p>
                  <button
                    type="button"
                    aria-label={`Edit question ${i + 1}`}
                    className="shrink-0 text-gray-500"
                    onClick={() => setOpenId(q.id)}
                  >
                    <Pencil size={18} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove question ${i + 1}`}
                    className="shrink-0 text-red-600"
                    onClick={() => remove(q.id)}
                  >
                    <Trash2 size={18} />
                  </button>
                </div>
              ) : canEdit ? (
                <>
                  <div className="flex items-stretch gap-2">
                    <div className="min-w-0 flex-1">
                      <CreatableSearchSelect
                        size="xs"
                        placeholder="Select or type a question"
                        options={optionsFor(q.id)}
                        value={q.question}
                        onChange={(v) => update(q.id, { question: v })}
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove question ${i + 1}`}
                      className="flex aspect-square shrink-0 items-center justify-center text-red-600"
                      onClick={() => remove(q.id)}
                    >
                      <Trash2 size={20} />
                    </button>
                  </div>
                  <Input
                    type="textarea"
                    aria-label={`Answer to question ${i + 1}`}
                    rows={2}
                    placeholder="Answer or remark"
                    value={q.answer}
                    onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
                      update(q.id, { answer: e.target.value })
                    }
                  />
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-gray-900">{q.question || '—'}</p>
                  <p className="whitespace-pre-line text-sm text-gray-600">{q.answer || '—'}</p>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Section 3: where the interviewer documents the interview. */
export function InterviewNotesCard({
  initial,
  canEdit,
  questionOptions,
  submittedCount,
  totalInterviewers,
  isSaving = false,
  onSaveDraft,
  onSubmit,
}: {
  /** The viewing interviewer's own notes. */
  initial: InterviewerNotes;
  /** Questions already asked in interviews for this job opening. */
  questionOptions: string[];
  canEdit: boolean;
  submittedCount: number;
  totalInterviewers: number;
  /** A save or submit is in flight. */
  isSaving?: boolean;
  onSaveDraft: (notes: InterviewNotes) => void;
  onSubmit: (notes: InterviewNotes) => void;
}) {
  const submitted = initial.submittedAt !== null;
  const editable = canEdit && !submitted;
  const [questions, setQuestions] = useState<InterviewQuestion[]>(initial.questions);
  const [notes, setNotes] = useState(initial.notes);
  const [rating, setRating] = useState(initial.rating);
  const [recommendation, setRecommendation] = useState(initial.recommendation);

  return (
    <section className={cardClass('p-5 flex flex-col gap-4')}>
      <h2 className="text-base font-bold text-gray-900">My Notes</h2>
      <p className="-mt-2 text-xs text-gray-500">
        Only you can see these until the interview is complete.
      </p>
      <QuestionsAsked
        questions={questions}
        canEdit={editable}
        options={questionOptions}
        onChange={setQuestions}
      />
      <Input
        type="textarea"
        label="Notes"
        rows={4}
        placeholder="Write down what was discussed, strengths, concerns..."
        value={notes}
        disabled={!editable}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
      />
      <div className="flex flex-col gap-1">
        <span className="text-sm font-bold text-gray-900">Overall rating</span>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              disabled={!editable}
              aria-label={`${n} out of 5`}
              onClick={() => setRating(rating === n ? null : n)}
            >
              <Star
                size={22}
                className={cn(
                  rating !== null && n <= rating
                    ? 'fill-amber-400 text-amber-400'
                    : 'text-gray-300',
                )}
              />
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-bold text-gray-900">Recommendation</span>
        <SearchSelect
          size="sm"
          placeholder="Select a recommendation"
          options={RECOMMENDATIONS}
          value={recommendation ?? ''}
          disabled={!editable}
          onChange={(v) => setRecommendation((v || null) as InterviewRecommendation | null)}
        />
      </div>
      {editable && (
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={isSaving}
              onClick={() => onSaveDraft({ questions, notes, rating, recommendation })}
            >
              Save draft
            </Button>
            <Button
              className="flex-1"
              isLoading={isSaving}
              onClick={() => onSubmit({ questions, notes, rating, recommendation })}
            >
              Submit my notes
            </Button>
          </div>
          <p className="text-xs text-gray-500">
            Submitting locks your notes. {submittedCount} of {totalInterviewers} interviewers have
            submitted.
          </p>
        </div>
      )}
      {submitted && (
        <p className="rounded-input bg-green-50 px-3 py-2 text-xs text-green-700">
          You submitted on {formatDate(initial.submittedAt as string)},{' '}
          {formatTime(initial.submittedAt as string)}.{' '}
          {submittedCount < totalInterviewers
            ? `Waiting on ${totalInterviewers - submittedCount} of ${totalInterviewers} interviewers.`
            : 'All interviewers have submitted.'}
        </p>
      )}
    </section>
  );
}

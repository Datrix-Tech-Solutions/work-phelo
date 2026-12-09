import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { computeMatchScore, computeScreeningScore } from '@/lib/hr/candidateMatch';
import type { MatchCriterion, MatchResult } from '@/lib/hr/candidateMatch';
import {
  useCandidate,
  useCandidateInterviews,
  useVacancyRequirements,
} from '@/hooks/hr/useRecruitment';
import type {
  CandidateInterview,
  CandidateInterviewScore,
  InterviewCandidateRow,
  InterviewDetail,
  InterviewListItem,
  InterviewNotes,
  InterviewRecommendation,
  InterviewVacancyRow,
  InterviewerNotes,
  InterviewerStatus,
  ScreeningDecisions,
} from '@/types/recruitment';

interface Result<T> {
  data: T;
  isLoading: boolean;
}

const INTERVIEWS_KEY = ['recruitment', 'interviews'] as const;
/** The overview lists are paged on the server; this is the most a page can hold. */
const OVERVIEW_LIMIT = 100;

// ─── Overview: job openings, then candidates ────────────────────────────────────────

interface ApiVacancyRow {
  id: string;
  title: string;
  candidates: number;
  upcoming: number;
  completed: number;
  nextAt: string | null;
}

/** Level 1: every job opening that has interviews. */
export function useInterviewVacancies(): Result<InterviewVacancyRow[]> {
  const { data, isLoading } = useQuery({
    queryKey: [...INTERVIEWS_KEY, 'vacancies'],
    queryFn: async (): Promise<InterviewVacancyRow[]> => {
      const res = await api.get<{ items: ApiVacancyRow[] }>(
        '/hr/recruitment/interviews/vacancies',
        {
          params: { limit: OVERVIEW_LIMIT },
        },
      );
      return res.data.items;
    },
  });
  return { data: data ?? [], isLoading };
}

interface ApiVacancyCandidates {
  vacancy: { id: string; title: string };
  items: Array<{
    id: string;
    firstName: string;
    lastName: string;
    upcoming: number;
    completed: number;
    nextAt: string | null;
  }>;
}

/** Level 2: the candidates with interviews under one job opening. */
export function useVacancyInterviewCandidates(
  vacancyId: string,
): Result<{ title: string | null; candidates: InterviewCandidateRow[] }> {
  const { data, isLoading } = useQuery({
    queryKey: [...INTERVIEWS_KEY, 'vacancy-candidates', vacancyId],
    queryFn: async () => {
      const res = await api.get<ApiVacancyCandidates>(
        `/hr/recruitment/interviews/vacancies/${vacancyId}/candidates`,
        { params: { limit: OVERVIEW_LIMIT } },
      );
      return {
        title: res.data.vacancy.title,
        candidates: res.data.items.map(
          (c): InterviewCandidateRow => ({
            id: c.id,
            name: `${c.firstName} ${c.lastName}`.trim(),
            upcoming: c.upcoming,
            completed: c.completed,
            nextAt: c.nextAt,
          }),
        ),
      };
    },
    enabled: !!vacancyId,
    retry: false,
  });
  return { data: data ?? { title: null, candidates: [] }, isLoading };
}

// ─── One candidate's interviews ─────────────────────────────────────────────────────

/** Level 3: one candidate's interviews, with the overall interview rating. */
export function useCandidateInterviewList(candidateId: string): Result<{
  candidateName: string | null;
  vacancyTitle: string | null;
  interviews: InterviewListItem[];
  /** Average final rating (out of 5) across completed interviews, and how many counted. */
  overallRating: number | null;
  ratedCount: number;
}> {
  const { data: candidate, isLoading: candidateLoading } = useCandidate(candidateId);
  const { data: raw = [], isLoading: interviewsLoading } = useCandidateInterviews(candidateId);
  const candidateName = candidate ? `${candidate.firstName} ${candidate.lastName}`.trim() : null;
  const vacancyTitle = candidate?.vacancy?.title ?? null;
  const interviews: InterviewListItem[] = [...raw]
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .map((i) => ({
      ...i,
      candidateId,
      candidateName: candidateName ?? '',
      vacancyId: candidate?.vacancyId ?? '',
      vacancyTitle: vacancyTitle ?? '',
    }));
  const ratings = interviews
    .filter((i) => i.status === 'COMPLETED' && i.finalRating != null)
    .map((i) => i.finalRating as number);
  return {
    data: {
      candidateName,
      vacancyTitle,
      interviews,
      overallRating: ratings.length
        ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10
        : null,
      ratedCount: ratings.length,
    },
    isLoading: candidateLoading || interviewsLoading,
  };
}

// ─── One interview: the candidate, and the notes taken ──────────────────────────────

interface ApiNotes {
  employeeId: string;
  firstName: string;
  lastName: string;
  rating: number | null;
  recommendation: InterviewRecommendation | null;
  notes: string | null;
  questions: Array<{ id: string; question: string; answer: string | null }>;
  submittedAt: string | null;
}

interface ApiNotesResponse {
  interviewId: string;
  status: CandidateInterview['status'];
  totalInterviewers: number;
  submittedCount: number;
  interviewers: InterviewerStatus[];
  mine: ApiNotes | null;
  submissions: ApiNotes[];
  finalRating: number | null;
}

function toInterviewerNotes(n: ApiNotes): InterviewerNotes {
  return {
    interviewer: `${n.firstName} ${n.lastName}`.trim(),
    submittedAt: n.submittedAt,
    questions: n.questions.map((q) => ({ id: q.id, question: q.question, answer: q.answer ?? '' })),
    notes: n.notes ?? '',
    rating: n.rating,
    recommendation: n.recommendation,
  };
}

const notesKey = (candidateId: string, interviewId: string) =>
  [...INTERVIEWS_KEY, 'notes', candidateId, interviewId] as const;

/** The viewer's own notes, who has submitted, and (once complete) everyone's. */
export function useInterviewNotes(candidateId: string, interviewId: string) {
  return useQuery({
    queryKey: notesKey(candidateId, interviewId),
    queryFn: async () => {
      const res = await api.get<ApiNotesResponse>(
        `/hr/recruitment/candidates/${candidateId}/interviews/${interviewId}/notes`,
      );
      return res.data;
    },
    enabled: !!candidateId && !!interviewId,
    retry: false,
  });
}

/** The completed interviews of a candidate with their scores, oldest first. */
function scoresFrom(interviews: InterviewListItem[]): CandidateInterviewScore[] {
  return interviews
    .filter((i) => i.status === 'COMPLETED' && i.finalRating != null)
    .map((i) => ({
      interviewId: i.id,
      title: i.title,
      scheduledAt: i.scheduledAt,
      rating: i.finalRating as number,
      percent: Math.round(((i.finalRating as number) / 5) * 100),
    }));
}

function overallPercent(scores: CandidateInterviewScore[]): number | null {
  if (scores.length === 0) return null;
  return Math.round(scores.reduce((a, b) => a + b.percent, 0) / scores.length);
}

const EMPTY_NOTES: InterviewNotes = {
  questions: [],
  notes: '',
  rating: null,
  recommendation: null,
};

/** Level 4: one interview with its candidate and the viewing interviewer's notes. */
export function useInterviewDetail(
  candidateId: string,
  interviewId: string,
): Result<InterviewDetail | null> & {
  /** True when the signed-in user is one of the interview's assigned interviewers. */
  isInterviewer: boolean;
} {
  const list = useCandidateInterviewList(candidateId);
  const { data: candidate, isLoading: candidateLoading } = useCandidate(candidateId);
  const { data: scoring } = useVacancyRequirements(candidate?.vacancyId ?? '', true);
  const { data: notes, isLoading: notesLoading } = useInterviewNotes(candidateId, interviewId);

  const interview = list.data.interviews.find((i) => i.id === interviewId);
  const isLoading = list.isLoading || candidateLoading || notesLoading;
  if (!interview || !candidate || !notes) {
    return { data: null, isLoading, isInterviewer: false };
  }

  const decisions: ScreeningDecisions = Object.fromEntries(
    candidate.answers.flatMap((a) =>
      a.screeningDecision ? [[a.questionId, a.screeningDecision]] : [],
    ),
  );
  const match: MatchResult | null = computeMatchScore(candidate, scoring?.details);
  const screening: MatchCriterion | null = computeScreeningScore(
    decisions,
    scoring?.questions ?? [],
  );
  const scores = scoresFrom(list.data.interviews);

  return {
    data: {
      interview,
      candidate,
      match,
      screening,
      mine: notes.mine
        ? toInterviewerNotes(notes.mine)
        : { interviewer: '', submittedAt: null, ...EMPTY_NOTES },
      submissions: notes.submissions.map(toInterviewerNotes),
      submittedCount: notes.submittedCount,
      totalInterviewers: notes.totalInterviewers,
      finalRating: notes.finalRating,
      interviewScores: scores,
      interviewsOverall: overallPercent(scores),
    },
    isLoading,
    isInterviewer: notes.mine !== null,
  };
}

// ─── Saving notes ───────────────────────────────────────────────────────────────────

function toPayload(notes: InterviewNotes) {
  return {
    questions: notes.questions.map((q) => ({
      question: q.question,
      answer: q.answer || undefined,
    })),
    notes: notes.notes || undefined,
    rating: notes.rating ?? undefined,
    recommendation: notes.recommendation ?? undefined,
  };
}

/** Saves a draft, or submits the viewer's notes. Submitting may complete the interview. */
export function useSaveInterviewNotes(candidateId: string, interviewId: string) {
  const queryClient = useQueryClient();
  const base = `/hr/recruitment/candidates/${candidateId}/interviews/${interviewId}`;
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: INTERVIEWS_KEY }),
      // Completing an interview changes the candidate's score and interview list.
      queryClient.invalidateQueries({ queryKey: ['recruitment', 'candidates'] }),
    ]);

  const saveDraft = useMutation({
    mutationFn: async (notes: InterviewNotes) => {
      await api.put(`${base}/my-notes`, toPayload(notes));
    },
    onSuccess: refresh,
  });
  const submit = useMutation({
    mutationFn: async (notes: InterviewNotes): Promise<{ interviewCompleted: boolean }> => {
      const res = await api.post<{ interviewCompleted?: boolean }>(
        `${base}/my-notes/submit`,
        toPayload(notes),
      );
      return { interviewCompleted: res.data.interviewCompleted === true };
    },
    onSuccess: refresh,
  });
  return { saveDraft, submit };
}

// ─── Question bank ──────────────────────────────────────────────────────────────────

const STARTER_QUESTIONS = [
  'Tell us about yourself and your background.',
  'Why do you want this role?',
  'Describe a difficult problem you solved and how.',
  'How do you handle tight deadlines and competing priorities?',
  'Where do you see yourself in three years?',
];

/** Questions already asked in interviews for one job opening, for the question dropdown. */
export function useVacancyQuestionBank(vacancyId: string): string[] {
  const { data } = useQuery({
    queryKey: [...INTERVIEWS_KEY, 'question-bank', vacancyId],
    queryFn: async () => {
      const res = await api.get<{ questions: string[] }>(
        '/hr/recruitment/interviews/question-bank',
        { params: { vacancyId } },
      );
      return res.data.questions;
    },
    enabled: !!vacancyId,
  });
  return [...new Set([...STARTER_QUESTIONS, ...(data ?? [])])];
}

import { Injectable, NotFoundException } from '@nestjs/common';
import {
  Prisma,
  RecruitmentApplicationStatus,
  RecruitmentInterviewStatus,
} from '../../prisma/generated/client';
import { PrismaService } from '../prisma/prisma.service';
import { QueryInterviewOverviewDto } from './dto/interview-overview.dto';

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
/** The most questions the dropdown for one job opening is given. */
const MAX_QUESTION_BANK = 200;

const INTERVIEW_COUNT_SELECT = {
  select: { status: true, scheduledAt: true },
} satisfies Prisma.RecruitmentApplication$interviewsArgs;

interface InterviewTally {
  upcoming: number;
  completed: number;
  /** ISO date-time of the soonest scheduled interview, or null. */
  nextAt: string | null;
}

function tally(
  interviews: Array<{ status: RecruitmentInterviewStatus; scheduledAt: Date }>,
): InterviewTally {
  const scheduled = interviews.filter(
    (i) => i.status === RecruitmentInterviewStatus.SCHEDULED,
  );
  const next = scheduled.reduce<Date | null>(
    (soonest, i) =>
      soonest === null || i.scheduledAt < soonest ? i.scheduledAt : soonest,
    null,
  );
  return {
    upcoming: scheduled.length,
    completed: interviews.filter(
      (i) => i.status === RecruitmentInterviewStatus.COMPLETED,
    ).length,
    nextAt: next ? next.toISOString() : null,
  };
}

/**
 * The Interviews menu: job openings that have interviews, the candidates under one of them, and
 * the questions already asked for an opening. Everything is tenant-scoped and paginated on the
 * server, so the screens never fetch a candidate at a time.
 */
@Injectable()
export class RecruitmentInterviewOverviewService {
  constructor(private readonly prisma: PrismaService) {}

  /** Job openings that have at least one interview, with their interview counts. */
  async listVacancies(tenantId: string, query: QueryInterviewOverviewDto) {
    const page = this.page(query.page);
    const limit = this.limit(query.limit);
    const search = query.search?.trim();
    const withInterviews = {
      status: RecruitmentApplicationStatus.SUBMITTED,
      interviews: { some: {} },
    } satisfies Prisma.RecruitmentApplicationWhereInput;
    const where: Prisma.RecruitmentVacancyWhereInput = {
      tenantId,
      applications: { some: withInterviews },
      ...(search ? { title: { contains: search, mode: 'insensitive' } } : {}),
    };

    const [vacancies, total] = await this.prisma.$transaction([
      this.prisma.recruitmentVacancy.findMany({
        where,
        select: {
          id: true,
          title: true,
          applications: {
            where: withInterviews,
            select: { id: true, interviews: INTERVIEW_COUNT_SELECT },
          },
        },
        orderBy: [{ title: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.recruitmentVacancy.count({ where }),
    ]);

    return {
      items: vacancies.map((vacancy) => ({
        id: vacancy.id,
        title: vacancy.title,
        candidates: vacancy.applications.length,
        ...tally(vacancy.applications.flatMap((a) => a.interviews)),
      })),
      meta: { page, limit, total },
    };
  }

  /** Candidates with interviews under one job opening, with their interview counts. */
  async listVacancyCandidates(
    tenantId: string,
    vacancyId: string,
    query: QueryInterviewOverviewDto,
  ) {
    const vacancy = await this.prisma.recruitmentVacancy.findFirst({
      where: { id: vacancyId, tenantId },
      select: { id: true, title: true },
    });
    if (!vacancy) throw new NotFoundException('Job opening not found');

    const page = this.page(query.page);
    const limit = this.limit(query.limit);
    const search = query.search?.trim();
    const where: Prisma.RecruitmentApplicationWhereInput = {
      tenantId,
      vacancyId,
      status: RecruitmentApplicationStatus.SUBMITTED,
      interviews: { some: {} },
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [candidates, total] = await this.prisma.$transaction([
      this.prisma.recruitmentApplication.findMany({
        where,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          interviews: INTERVIEW_COUNT_SELECT,
        },
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.recruitmentApplication.count({ where }),
    ]);

    return {
      vacancy,
      items: candidates.map((candidate) => ({
        id: candidate.id,
        firstName: candidate.firstName,
        lastName: candidate.lastName,
        ...tally(candidate.interviews),
      })),
      meta: { page, limit, total },
    };
  }

  /**
   * Questions already asked in interviews for one job opening, for the question dropdown.
   * Only questions an interviewer has submitted are used, so nobody's unsent draft leaks.
   */
  async questionBank(tenantId: string, vacancyId: string) {
    const rows = await this.prisma.recruitmentInterviewQuestion.findMany({
      where: {
        tenantId,
        interviewer: {
          submittedAt: { not: null },
          interview: { application: { vacancyId, tenantId } },
        },
      },
      distinct: ['question'],
      select: { question: true },
      orderBy: { question: 'asc' },
      take: MAX_QUESTION_BANK,
    });
    return { questions: rows.map((row) => row.question) };
  }

  private page(page?: number) {
    return Math.max(page ?? DEFAULT_PAGE, 1);
  }

  private limit(limit?: number) {
    return Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  }
}

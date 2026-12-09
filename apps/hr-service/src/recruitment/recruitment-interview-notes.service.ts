import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RequestUser } from '@work-phelo/types';
import {
  Prisma,
  RecruitmentApplicationStatus,
  RecruitmentInterviewStatus,
} from '../../prisma/generated/client';
import { FieldEncryptionService } from '../crypto/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { SaveInterviewNotesDto } from './dto/interview-notes.dto';
import { averageRating } from './interview-rating';

const INTERVIEWER_INCLUDE = {
  employee: { select: { id: true, firstName: true, lastName: true } },
  questions: { orderBy: [{ sortOrder: 'asc' as const }] },
} satisfies Prisma.RecruitmentInterviewerInclude;

type InterviewerRow = Prisma.RecruitmentInterviewerGetPayload<{
  include: typeof INTERVIEWER_INCLUDE;
}>;

/**
 * Interview notes written by each interviewer.
 *
 * Every assigned interviewer keeps their own notes, private until the interview is COMPLETED.
 * That happens once the last assigned interviewer submits. The interviewer is always the
 * employee behind the verified login, never anything the client sends.
 */
@Injectable()
export class RecruitmentInterviewNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: FieldEncryptionService,
  ) {}

  /**
   * The caller's own notes, who has submitted, and, only once the interview is COMPLETED,
   * every interviewer's submission with the final rating.
   */
  async getNotes(
    tenantId: string,
    user: RequestUser,
    candidateId: string,
    interviewId: string,
  ) {
    const interview = await this.loadInterview(
      this.prisma,
      tenantId,
      candidateId,
      interviewId,
    );
    const employee = await this.findEmployee(tenantId, user);
    const rows = await this.prisma.recruitmentInterviewer.findMany({
      where: { tenantId, interviewId },
      include: INTERVIEWER_INCLUDE,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    const completed = interview.status === RecruitmentInterviewStatus.COMPLETED;
    const mine = employee
      ? (rows.find((row) => row.employeeId === employee.id) ?? null)
      : null;
    const submitted = rows.filter((row) => row.submittedAt !== null);

    return {
      interviewId,
      status: interview.status,
      totalInterviewers: rows.length,
      submittedCount: submitted.length,
      interviewers: rows.map((row) => ({
        employeeId: row.employeeId,
        firstName: row.employee.firstName,
        lastName: row.employee.lastName,
        submitted: row.submittedAt !== null,
      })),
      mine: mine ? this.serializeNotes(mine) : null,
      // Nobody else's content leaves the server before the interview is complete.
      submissions: completed
        ? submitted.map((row) => this.serializeNotes(row))
        : [],
      finalRating: completed
        ? averageRating(submitted.map((row) => row.rating))
        : null,
    };
  }

  /** Saves the caller's draft, replacing what they had. Locked once they have submitted. */
  async saveMyNotes(
    tenantId: string,
    user: RequestUser,
    candidateId: string,
    interviewId: string,
    dto: SaveInterviewNotesDto,
  ) {
    const employee = await this.requireEmployee(tenantId, user);
    const content = this.normalise(dto);
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lockAndLoadOwnRow(
        tx,
        tenantId,
        candidateId,
        interviewId,
        employee.id,
      );
      await this.writeNotes(tx, tenantId, row.id, content);
    });
    return this.getNotes(tenantId, user, candidateId, interviewId);
  }

  /**
   * Saves the caller's notes and locks them. When this was the last assigned interviewer to
   * submit, the interview is completed in the same transaction. The candidate's stage is left
   * where it is; recruiters move it with Change Stage.
   */
  async submitMyNotes(
    tenantId: string,
    user: RequestUser,
    candidateId: string,
    interviewId: string,
    dto: SaveInterviewNotesDto,
  ) {
    const employee = await this.requireEmployee(tenantId, user);
    const content = this.normalise(dto);
    const interviewCompleted = await this.prisma.$transaction(async (tx) => {
      const row = await this.lockAndLoadOwnRow(
        tx,
        tenantId,
        candidateId,
        interviewId,
        employee.id,
      );
      await this.writeNotes(tx, tenantId, row.id, content);
      await tx.recruitmentInterviewer.update({
        where: { id: row.id },
        data: { submittedAt: new Date() },
      });
      const waiting = await tx.recruitmentInterviewer.count({
        where: { tenantId, interviewId, submittedAt: null },
      });
      if (waiting > 0) return false;
      await tx.recruitmentInterview.update({
        where: { id: interviewId },
        data: { status: RecruitmentInterviewStatus.COMPLETED },
      });
      return true;
    });
    return {
      ...(await this.getNotes(tenantId, user, candidateId, interviewId)),
      interviewCompleted,
    };
  }

  // ── Internals ────────────────────────────────────────────────────────────

  private async findEmployee(tenantId: string, user: RequestUser) {
    return this.prisma.employee.findFirst({
      where: { tenantId, userId: user.id },
      select: { id: true },
    });
  }

  private async requireEmployee(tenantId: string, user: RequestUser) {
    const employee = await this.findEmployee(tenantId, user);
    if (!employee) {
      throw new ForbiddenException('Only employees can write interview notes');
    }
    return employee;
  }

  private async loadInterview(
    db: Pick<PrismaService, 'recruitmentInterview'>,
    tenantId: string,
    candidateId: string,
    interviewId: string,
  ) {
    const interview = await db.recruitmentInterview.findFirst({
      where: {
        id: interviewId,
        tenantId,
        applicationId: candidateId,
        application: { status: RecruitmentApplicationStatus.SUBMITTED },
      },
      select: {
        id: true,
        status: true,
        application: { select: { onboardedAt: true } },
      },
    });
    if (!interview) throw new NotFoundException('Interview not found');
    return interview;
  }

  /**
   * Locks the interview so two interviewers submitting at once cannot both miss the other, then
   * returns the caller's own interviewer row. The interview must still be open, the caller
   * assigned to it, and their notes not yet submitted.
   */
  private async lockAndLoadOwnRow(
    tx: Prisma.TransactionClient,
    tenantId: string,
    candidateId: string,
    interviewId: string,
    employeeId: string,
  ) {
    await tx.$queryRaw`SELECT "id" FROM "hr"."RecruitmentInterview" WHERE "id" = ${interviewId} AND "tenantId" = ${tenantId} FOR UPDATE`;
    const interview = await this.loadInterview(
      tx,
      tenantId,
      candidateId,
      interviewId,
    );
    if (interview.application.onboardedAt) {
      throw new ConflictException('This candidate has already been onboarded');
    }
    if (interview.status !== RecruitmentInterviewStatus.SCHEDULED) {
      throw new ConflictException('Only scheduled interviews take notes');
    }
    const row = await tx.recruitmentInterviewer.findFirst({
      where: { tenantId, interviewId, employeeId },
      select: { id: true, submittedAt: true },
    });
    if (!row) {
      throw new ForbiddenException(
        'You are not an interviewer on this interview',
      );
    }
    if (row.submittedAt) {
      throw new ConflictException('You have already submitted your notes');
    }
    return row;
  }

  private async writeNotes(
    tx: Prisma.TransactionClient,
    tenantId: string,
    interviewerId: string,
    content: NormalisedNotes,
  ) {
    await tx.recruitmentInterviewQuestion.deleteMany({
      where: { tenantId, interviewerId },
    });
    if (content.questions.length > 0) {
      await tx.recruitmentInterviewQuestion.createMany({
        data: content.questions.map((q, index) => ({
          tenantId,
          interviewerId,
          question: q.question,
          answer: this.encryption.encrypt(q.answer) ?? null,
          sortOrder: index,
        })),
      });
    }
    await tx.recruitmentInterviewer.update({
      where: { id: interviewerId },
      data: {
        rating: content.rating,
        recommendation: content.recommendation,
        notes: this.encryption.encrypt(content.notes) ?? null,
      },
    });
  }

  /** Trims text, drops blank question rows, and refuses an answer with no question. */
  private normalise(dto: SaveInterviewNotesDto): NormalisedNotes {
    const questions: NormalisedNotes['questions'] = [];
    for (const raw of dto.questions) {
      const question = raw.question.trim();
      const answer = raw.answer?.trim() || null;
      if (!question && !answer) continue;
      if (!question) {
        throw new BadRequestException('Every answer needs its question');
      }
      questions.push({ question, answer });
    }
    return {
      questions,
      notes: dto.notes?.trim() || null,
      rating: dto.rating ?? null,
      recommendation: dto.recommendation ?? null,
    };
  }

  private serializeNotes(row: InterviewerRow) {
    return {
      employeeId: row.employeeId,
      firstName: row.employee.firstName,
      lastName: row.employee.lastName,
      rating: row.rating,
      recommendation: row.recommendation,
      notes: this.encryption.decrypt(row.notes) ?? null,
      questions: row.questions.map((q) => ({
        id: q.id,
        question: q.question,
        answer: this.encryption.decrypt(q.answer) ?? null,
      })),
      submittedAt: row.submittedAt,
    };
  }
}

interface NormalisedNotes {
  questions: Array<{ question: string; answer: string | null }>;
  notes: string | null;
  rating: number | null;
  recommendation: SaveInterviewNotesDto['recommendation'] | null;
}

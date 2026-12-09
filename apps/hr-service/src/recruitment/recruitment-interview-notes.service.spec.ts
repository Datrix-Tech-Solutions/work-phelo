/// <reference types="jest" />

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { jest, describe, beforeEach, it, expect } from '@jest/globals';
import {
  RecruitmentInterviewRecommendation,
  RecruitmentInterviewStatus,
} from '../../prisma/generated/client';
import { RecruitmentInterviewNotesService } from './recruitment-interview-notes.service';

const user = { id: 'user-1', tenantId: 'tenant-1' } as any;
const ME = 'employee-me';
const OTHER = 'employee-other';

function createPrismaMock() {
  const prisma: any = {
    $queryRaw: jest.fn(),
    employee: { findFirst: jest.fn() },
    recruitmentInterview: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    recruitmentInterviewer: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    recruitmentInterviewQuestion: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
    },
    $transaction: jest.fn((fn: any) => fn(prisma)),
  };
  return prisma;
}

/** Stand-in for FieldEncryptionService: a visible prefix instead of real ciphertext. */
const encryption: any = {
  encrypt: (v: string | null | undefined) =>
    v === undefined || v === null ? v : `enc(${v})`,
  decrypt: (v: string | null | undefined) =>
    v === undefined || v === null ? v : v.replace(/^enc\((.*)\)$/s, '$1'),
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'row-me',
    tenantId: 'tenant-1',
    interviewId: 'interview-1',
    employeeId: ME,
    rating: null,
    recommendation: null,
    notes: null,
    submittedAt: null,
    createdAt: new Date('2026-10-01T00:00:00Z'),
    employee: { id: ME, firstName: 'Mavis', lastName: 'Ankrah' },
    questions: [],
    ...overrides,
  };
}

function interview(overrides: Record<string, unknown> = {}) {
  return {
    id: 'interview-1',
    status: RecruitmentInterviewStatus.SCHEDULED,
    application: { onboardedAt: null },
    ...overrides,
  };
}

const content = {
  questions: [{ question: 'Why us?', answer: 'Great culture' }],
  notes: 'Strong candidate',
  rating: 4,
  recommendation: RecruitmentInterviewRecommendation.PROCEED,
};

describe('RecruitmentInterviewNotesService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: RecruitmentInterviewNotesService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new RecruitmentInterviewNotesService(prisma, encryption);
    prisma.employee.findFirst.mockResolvedValue({ id: ME });
    prisma.recruitmentInterview.findFirst.mockResolvedValue(interview());
    prisma.recruitmentInterviewer.findFirst.mockResolvedValue({
      id: 'row-me',
      submittedAt: null,
    });
    prisma.recruitmentInterviewer.count.mockResolvedValue(1);
    prisma.recruitmentInterviewer.findMany.mockResolvedValue([row()]);
  });

  describe('getNotes', () => {
    it('finds the interviewer from the login, never from the request', async () => {
      await service.getNotes('tenant-1', user, 'candidate-1', 'interview-1');

      expect(prisma.employee.findFirst).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', userId: 'user-1' },
        select: { id: true },
      });
    });

    it('is scoped to the tenant and the candidate', async () => {
      await service.getNotes('tenant-1', user, 'candidate-1', 'interview-1');

      expect(prisma.recruitmentInterview.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'interview-1',
            tenantId: 'tenant-1',
            applicationId: 'candidate-1',
          }),
        }),
      );
      expect(prisma.recruitmentInterviewer.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { tenantId: 'tenant-1', interviewId: 'interview-1' },
        }),
      );
    });

    it('does not disclose an interview from another tenant or candidate', async () => {
      prisma.recruitmentInterview.findFirst.mockResolvedValue(null);

      await expect(
        service.getNotes('tenant-1', user, 'candidate-1', 'interview-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it("keeps other interviewers' notes and ratings private until the interview is complete", async () => {
      prisma.recruitmentInterviewer.findMany.mockResolvedValue([
        row({ notes: 'enc(mine)', rating: 3 }),
        row({
          id: 'row-other',
          employeeId: OTHER,
          employee: { id: OTHER, firstName: 'Sam', lastName: 'Addo' },
          notes: 'enc(SECRET OPINION)',
          rating: 5,
          recommendation: RecruitmentInterviewRecommendation.PROCEED,
          submittedAt: new Date('2026-10-02T00:00:00Z'),
          questions: [
            { id: 'q1', question: 'Why us?', answer: 'enc(SECRET ANSWER)' },
          ],
        }),
      ]);

      const result = await service.getNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
      );

      expect(result.mine?.notes).toBe('mine');
      expect(result.submissions).toEqual([]);
      expect(result.finalRating).toBeNull();
      expect(result.submittedCount).toBe(1);
      expect(result.totalInterviewers).toBe(2);
      expect(result.interviewers.map((i) => i.submitted)).toEqual([
        false,
        true,
      ]);
      const body = JSON.stringify(result);
      expect(body).not.toContain('SECRET OPINION');
      expect(body).not.toContain('SECRET ANSWER');
    });

    it('returns every submission and the final rating once the interview is complete', async () => {
      prisma.recruitmentInterview.findFirst.mockResolvedValue(
        interview({ status: RecruitmentInterviewStatus.COMPLETED }),
      );
      const submittedAt = new Date('2026-10-02T00:00:00Z');
      prisma.recruitmentInterviewer.findMany.mockResolvedValue([
        row({ rating: 4, notes: 'enc(good)', submittedAt }),
        row({
          id: 'row-other',
          employeeId: OTHER,
          employee: { id: OTHER, firstName: 'Sam', lastName: 'Addo' },
          rating: 5,
          notes: 'enc(great)',
          submittedAt,
          questions: [
            { id: 'q1', question: 'Why us?', answer: 'enc(Culture)' },
          ],
        }),
      ]);

      const result = await service.getNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
      );

      expect(result.finalRating).toBe(4.5);
      expect(result.submissions).toHaveLength(2);
      expect(result.submissions[1]).toEqual(
        expect.objectContaining({
          notes: 'great',
          questions: [{ id: 'q1', question: 'Why us?', answer: 'Culture' }],
        }),
      );
    });

    it('does not count an interviewer who never submitted towards the final rating', async () => {
      prisma.recruitmentInterview.findFirst.mockResolvedValue(
        interview({ status: RecruitmentInterviewStatus.COMPLETED }),
      );
      prisma.recruitmentInterviewer.findMany.mockResolvedValue([
        row({ rating: 2, submittedAt: new Date() }),
        row({
          id: 'row-other',
          employeeId: OTHER,
          rating: 5,
          submittedAt: null,
        }),
      ]);

      const result = await service.getNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
      );

      expect(result.finalRating).toBe(2);
      expect(result.submissions).toHaveLength(1);
    });

    it('shows no personal notes to someone who is not an interviewer', async () => {
      prisma.employee.findFirst.mockResolvedValue({ id: 'recruiter' });

      const result = await service.getNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
      );

      expect(result.mine).toBeNull();
    });
  });

  describe('saveMyNotes', () => {
    it('encrypts the notes and the answers at rest', async () => {
      await service.saveMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        content,
      );

      expect(
        prisma.recruitmentInterviewQuestion.createMany,
      ).toHaveBeenCalledWith({
        data: [
          {
            tenantId: 'tenant-1',
            interviewerId: 'row-me',
            question: 'Why us?',
            answer: 'enc(Great culture)',
            sortOrder: 0,
          },
        ],
      });
      expect(prisma.recruitmentInterviewer.update).toHaveBeenCalledWith({
        where: { id: 'row-me' },
        data: {
          rating: 4,
          recommendation: RecruitmentInterviewRecommendation.PROCEED,
          notes: 'enc(Strong candidate)',
        },
      });
    });

    it('replaces the previous questions and never submits', async () => {
      await service.saveMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        {
          ...content,
          questions: [],
        },
      );

      expect(
        prisma.recruitmentInterviewQuestion.deleteMany,
      ).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', interviewerId: 'row-me' },
      });
      expect(
        prisma.recruitmentInterviewQuestion.createMany,
      ).not.toHaveBeenCalled();
      expect(prisma.recruitmentInterview.update).not.toHaveBeenCalled();
      const data = prisma.recruitmentInterviewer.update.mock.calls[0][0].data;
      expect(data).not.toHaveProperty('submittedAt');
    });

    it('drops blank question rows', async () => {
      await service.saveMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        {
          ...content,
          questions: [
            { question: '  ', answer: '' },
            { question: ' Why us? ', answer: '  ' },
          ],
        },
      );

      const rows =
        prisma.recruitmentInterviewQuestion.createMany.mock.calls[0][0].data;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toEqual(
        expect.objectContaining({ question: 'Why us?', answer: null }),
      );
    });

    it('refuses an answer that has no question', async () => {
      await expect(
        service.saveMyNotes('tenant-1', user, 'candidate-1', 'interview-1', {
          ...content,
          questions: [{ question: '', answer: 'Something' }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('refuses someone without an employee profile', async () => {
      prisma.employee.findFirst.mockResolvedValue(null);

      await expect(
        service.saveMyNotes(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          content,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('refuses an employee who is not an interviewer on this interview', async () => {
      prisma.recruitmentInterviewer.findFirst.mockResolvedValue(null);

      await expect(
        service.saveMyNotes(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          content,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.recruitmentInterviewer.update).not.toHaveBeenCalled();
    });

    it('looks the interviewer up by tenant, interview and the login’s employee', async () => {
      await service.saveMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        content,
      );

      expect(prisma.recruitmentInterviewer.findFirst).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          interviewId: 'interview-1',
          employeeId: ME,
        },
        select: { id: true, submittedAt: true },
      });
    });

    it('locks notes that were already submitted', async () => {
      prisma.recruitmentInterviewer.findFirst.mockResolvedValue({
        id: 'row-me',
        submittedAt: new Date(),
      });

      await expect(
        service.saveMyNotes(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          content,
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.recruitmentInterviewer.update).not.toHaveBeenCalled();
    });

    it.each([
      RecruitmentInterviewStatus.COMPLETED,
      RecruitmentInterviewStatus.CANCELLED,
    ])('refuses notes on a %s interview', async (status) => {
      prisma.recruitmentInterview.findFirst.mockResolvedValue(
        interview({ status }),
      );

      await expect(
        service.saveMyNotes(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          content,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('refuses notes for a candidate who has already been onboarded', async () => {
      prisma.recruitmentInterview.findFirst.mockResolvedValue(
        interview({ application: { onboardedAt: new Date() } }),
      );

      await expect(
        service.saveMyNotes(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          content,
        ),
      ).rejects.toThrow(ConflictException);
    });
  });

  describe('submitMyNotes', () => {
    it('locks the interview before anything is read, so simultaneous submits are serialised', async () => {
      const order: string[] = [];
      prisma.$queryRaw.mockImplementation(async () => {
        order.push('lock');
      });
      prisma.recruitmentInterview.findFirst.mockImplementation(async () => {
        order.push('read');
        return interview();
      });

      await service.submitMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        content,
      );

      expect(order.slice(0, 2)).toEqual(['lock', 'read']);
    });

    it('locks the interviewer notes and waits for the others', async () => {
      prisma.recruitmentInterviewer.count.mockResolvedValue(1);

      const result = await service.submitMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        content,
      );

      expect(prisma.recruitmentInterviewer.update).toHaveBeenCalledWith({
        where: { id: 'row-me' },
        data: { submittedAt: expect.any(Date) },
      });
      expect(prisma.recruitmentInterviewer.count).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          interviewId: 'interview-1',
          submittedAt: null,
        },
      });
      expect(prisma.recruitmentInterview.update).not.toHaveBeenCalled();
      expect(result.interviewCompleted).toBe(false);
    });

    it('completes the interview when the last interviewer submits', async () => {
      prisma.recruitmentInterviewer.count.mockResolvedValue(0);

      const result = await service.submitMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        content,
      );

      expect(prisma.recruitmentInterview.update).toHaveBeenCalledWith({
        where: { id: 'interview-1' },
        data: { status: RecruitmentInterviewStatus.COMPLETED },
      });
      expect(result.interviewCompleted).toBe(true);
    });

    it('does not move the candidate to another stage', async () => {
      prisma.recruitmentInterviewer.count.mockResolvedValue(0);
      prisma.recruitmentApplication = { update: jest.fn() };

      await service.submitMyNotes(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        content,
      );

      expect(prisma.recruitmentApplication.update).not.toHaveBeenCalled();
    });

    it('refuses a second submit', async () => {
      prisma.recruitmentInterviewer.findFirst.mockResolvedValue({
        id: 'row-me',
        submittedAt: new Date(),
      });

      await expect(
        service.submitMyNotes(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          content,
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.recruitmentInterview.update).not.toHaveBeenCalled();
    });

    it('refuses someone who is not an interviewer', async () => {
      prisma.recruitmentInterviewer.findFirst.mockResolvedValue(null);

      await expect(
        service.submitMyNotes(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          content,
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(prisma.recruitmentInterview.update).not.toHaveBeenCalled();
    });
  });
});

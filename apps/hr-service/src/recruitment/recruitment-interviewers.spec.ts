/// <reference types="jest" />

import { BadRequestException, ConflictException } from '@nestjs/common';
import { jest, describe, beforeEach, it, expect } from '@jest/globals';
import {
  RecruitmentInterviewMode,
  RecruitmentInterviewStatus,
} from '../../prisma/generated/client';
import { RecruitmentService } from './recruitment.service';

const user = { id: 'user-1', tenantId: 'tenant-1' } as any;
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

function createPrismaMock() {
  const prisma: any = {
    recruitmentApplication: { findFirst: jest.fn(), update: jest.fn() },
    recruitmentStage: { findFirst: jest.fn() },
    recruitmentStageHistory: { create: jest.fn() },
    recruitmentInterview: {
      findFirst: jest.fn(),
      findFirstOrThrow: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
    },
    recruitmentInterviewer: {
      findMany: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    recruitmentInterviewQuestion: { deleteMany: jest.fn() },
    employee: { findFirst: jest.fn(), count: jest.fn() },
    $transaction: jest.fn((fn: any) => fn(prisma)),
  };
  return prisma;
}

function candidate() {
  return {
    id: 'candidate-1',
    firstName: 'Ama',
    email: 'ama@example.com',
    vacancy: { title: 'Accountant', companyName: 'Acme' },
    onboardedAt: null,
    currentStageId: 'stage-1',
    currentStage: { normalizedName: 'screening', sortOrder: 1 },
  };
}

function interview(overrides: Record<string, unknown> = {}) {
  return {
    id: 'interview-1',
    tenantId: 'tenant-1',
    applicationId: 'candidate-1',
    mode: RecruitmentInterviewMode.PHONE,
    status: RecruitmentInterviewStatus.SCHEDULED,
    scheduledAt: new Date('2099-01-01T10:00:00Z'),
    durationMinutes: 30,
    platform: null,
    meetingLink: null,
    phone: '+233201234567',
    location: null,
    notes: null,
    feedback: null,
    createdByEmployee: null,
    interviewers: [],
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    ...overrides,
  };
}

function interviewer(
  employeeId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    employeeId,
    rating: null,
    submittedAt: null,
    employee: { id: employeeId, firstName: 'First', lastName: employeeId },
    ...overrides,
  };
}

describe('Interview interviewers', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: RecruitmentService;
  const notifier = { interviewScheduled: jest.fn() } as any;
  const create = {
    mode: RecruitmentInterviewMode.PHONE,
    scheduledAt: '2099-01-01T10:00:00.000Z',
    durationMinutes: 30,
    phone: '+233201234567',
  };

  beforeEach(() => {
    prisma = createPrismaMock();
    (notifier.interviewScheduled as jest.Mock<any>).mockResolvedValue(
      undefined,
    );
    service = new RecruitmentService(prisma, notifier);
    prisma.recruitmentApplication.findFirst.mockResolvedValue(candidate());
    prisma.employee.findFirst.mockResolvedValue({ id: 'actor' });
    prisma.recruitmentStage.findFirst.mockResolvedValue(null);
    prisma.recruitmentInterview.create.mockResolvedValue(interview());
    prisma.recruitmentInterview.findFirstOrThrow.mockResolvedValue(
      interview({ interviewers: [interviewer(A), interviewer(B)] }),
    );
    prisma.employee.count.mockResolvedValue(2);
  });

  describe('scheduling', () => {
    it('assigns the interviewers it was given, once each', async () => {
      const result = await service.scheduleCandidateInterview(
        'tenant-1',
        user,
        'candidate-1',
        { ...create, interviewerEmployeeIds: [A, B, A] },
      );

      expect(prisma.recruitmentInterviewer.createMany).toHaveBeenCalledWith({
        data: [
          { tenantId: 'tenant-1', interviewId: 'interview-1', employeeId: A },
          { tenantId: 'tenant-1', interviewId: 'interview-1', employeeId: B },
        ],
      });
      expect(result.interviewers.map((i) => i.employeeId)).toEqual([A, B]);
    });

    it('only accepts active employees of the same tenant', async () => {
      prisma.employee.count.mockResolvedValue(1);

      await expect(
        service.scheduleCandidateInterview('tenant-1', user, 'candidate-1', {
          ...create,
          interviewerEmployeeIds: [A, B],
        }),
      ).rejects.toThrow(BadRequestException);

      expect(prisma.employee.count).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          id: { in: [A, B] },
          employmentStatus: { in: ['ACTIVE', 'PROBATION'] },
        },
      });
      expect(prisma.recruitmentInterview.create).not.toHaveBeenCalled();
    });

    it('still schedules without interviewers, as before', async () => {
      const result = await service.scheduleCandidateInterview(
        'tenant-1',
        user,
        'candidate-1',
        create,
      );

      expect(prisma.employee.count).not.toHaveBeenCalled();
      expect(prisma.recruitmentInterviewer.createMany).not.toHaveBeenCalled();
      expect(result.interviewers).toEqual([]);
    });
  });

  describe('editing', () => {
    beforeEach(() => {
      prisma.recruitmentInterview.findFirst.mockResolvedValue(interview());
      prisma.recruitmentInterview.update.mockResolvedValue(
        interview({ interviewers: [interviewer(A), interviewer(C)] }),
      );
    });

    it('adds the new interviewers and removes the ones taken off, with their drafts', async () => {
      prisma.recruitmentInterviewer.findMany.mockResolvedValue([
        { id: 'row-a', employeeId: A, submittedAt: null },
        { id: 'row-b', employeeId: B, submittedAt: null },
      ]);
      prisma.employee.count.mockResolvedValue(2);

      await service.updateCandidateInterview(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        { interviewerEmployeeIds: [A, C] },
      );

      expect(
        prisma.recruitmentInterviewQuestion.deleteMany,
      ).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', interviewerId: { in: ['row-b'] } },
      });
      expect(prisma.recruitmentInterviewer.deleteMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1', id: { in: ['row-b'] } },
      });
      expect(prisma.recruitmentInterviewer.createMany).toHaveBeenCalledWith({
        data: [
          { tenantId: 'tenant-1', interviewId: 'interview-1', employeeId: C },
        ],
      });
    });

    it('will not remove an interviewer who has already submitted', async () => {
      prisma.recruitmentInterviewer.findMany.mockResolvedValue([
        { id: 'row-a', employeeId: A, submittedAt: new Date() },
      ]);
      prisma.employee.count.mockResolvedValue(1);

      await expect(
        service.updateCandidateInterview(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          { interviewerEmployeeIds: [B] },
        ),
      ).rejects.toThrow(ConflictException);
      expect(prisma.recruitmentInterviewer.deleteMany).not.toHaveBeenCalled();
      expect(prisma.recruitmentInterview.update).not.toHaveBeenCalled();
    });

    it('does not change the interviewers of a finished interview', async () => {
      prisma.recruitmentInterview.findFirst.mockResolvedValue(
        interview({ status: RecruitmentInterviewStatus.COMPLETED }),
      );

      await expect(
        service.updateCandidateInterview(
          'tenant-1',
          user,
          'candidate-1',
          'interview-1',
          { interviewerEmployeeIds: [A] },
        ),
      ).rejects.toThrow(ConflictException);
    });

    it('leaves the interviewers alone when none are sent', async () => {
      await service.updateCandidateInterview(
        'tenant-1',
        user,
        'candidate-1',
        'interview-1',
        { durationMinutes: 45 },
      );

      expect(prisma.recruitmentInterviewer.findMany).not.toHaveBeenCalled();
      expect(prisma.recruitmentInterviewer.deleteMany).not.toHaveBeenCalled();
    });
  });

  describe('what a listing shows', () => {
    beforeEach(() => {
      prisma.recruitmentInterview.findMany.mockResolvedValue([]);
    });

    it('shows only the average once complete, never a single interviewer’s rating', async () => {
      prisma.recruitmentInterview.findMany.mockResolvedValue([
        interview({
          status: RecruitmentInterviewStatus.COMPLETED,
          interviewers: [
            interviewer(A, { rating: 4, submittedAt: new Date() }),
            interviewer(B, { rating: 5, submittedAt: new Date() }),
          ],
        }),
      ]);

      const [row] = await service.listCandidateInterviews(
        'tenant-1',
        'candidate-1',
      );

      expect(row.finalRating).toBe(4.5);
      expect(row.submittedCount).toBe(2);
      expect(JSON.stringify(row.interviewers)).not.toContain('rating');
    });

    it('shows no rating while the interview is still open', async () => {
      prisma.recruitmentInterview.findMany.mockResolvedValue([
        interview({
          interviewers: [
            interviewer(A, { rating: 4, submittedAt: new Date() }),
            interviewer(B),
          ],
        }),
      ]);

      const [row] = await service.listCandidateInterviews(
        'tenant-1',
        'candidate-1',
      );

      expect(row.finalRating).toBeNull();
      expect(row.submittedCount).toBe(1);
      expect(row.interviewers.map((i) => i.submitted)).toEqual([true, false]);
    });
  });
});

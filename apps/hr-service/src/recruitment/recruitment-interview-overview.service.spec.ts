/// <reference types="jest" />

import { NotFoundException } from '@nestjs/common';
import { jest, describe, beforeEach, it, expect } from '@jest/globals';
import {
  RecruitmentApplicationStatus,
  RecruitmentInterviewStatus,
} from '../../prisma/generated/client';
import { RecruitmentInterviewOverviewService } from './recruitment-interview-overview.service';

const VAC = '11111111-1111-4111-8111-111111111111';

function createPrismaMock() {
  const prisma: any = {
    recruitmentVacancy: {
      findMany: jest.fn(),
      count: jest.fn(),
      findFirst: jest.fn(),
    },
    recruitmentApplication: { findMany: jest.fn(), count: jest.fn() },
    recruitmentInterviewQuestion: { findMany: jest.fn() },
    $transaction: jest.fn((input: any) => Promise.all(input)),
  };
  return prisma;
}

const at = (iso: string) => new Date(iso);

describe('RecruitmentInterviewOverviewService', () => {
  let prisma: ReturnType<typeof createPrismaMock>;
  let service: RecruitmentInterviewOverviewService;

  beforeEach(() => {
    prisma = createPrismaMock();
    service = new RecruitmentInterviewOverviewService(prisma);
  });

  describe('listVacancies', () => {
    it('is scoped to the tenant and to submitted candidates who have interviews', async () => {
      prisma.recruitmentVacancy.findMany.mockResolvedValue([]);
      prisma.recruitmentVacancy.count.mockResolvedValue(0);

      await service.listVacancies('tenant-1', {});

      const args = prisma.recruitmentVacancy.findMany.mock.calls[0][0];
      expect(args.where).toEqual({
        tenantId: 'tenant-1',
        applications: {
          some: {
            status: RecruitmentApplicationStatus.SUBMITTED,
            interviews: { some: {} },
          },
        },
      });
      expect(prisma.recruitmentVacancy.count).toHaveBeenCalledWith({
        where: args.where,
      });
    });

    it('counts candidates, upcoming and completed interviews and finds the next one', async () => {
      prisma.recruitmentVacancy.count.mockResolvedValue(1);
      prisma.recruitmentVacancy.findMany.mockResolvedValue([
        {
          id: VAC,
          title: 'Accountant',
          applications: [
            {
              id: 'c1',
              interviews: [
                {
                  status: RecruitmentInterviewStatus.COMPLETED,
                  scheduledAt: at('2026-01-01'),
                },
                {
                  status: RecruitmentInterviewStatus.SCHEDULED,
                  scheduledAt: at('2099-03-01'),
                },
                {
                  status: RecruitmentInterviewStatus.SCHEDULED,
                  scheduledAt: at('2099-02-01'),
                },
              ],
            },
            {
              id: 'c2',
              interviews: [
                {
                  status: RecruitmentInterviewStatus.CANCELLED,
                  scheduledAt: at('2099-01-01'),
                },
              ],
            },
          ],
        },
      ]);

      const result = await service.listVacancies('tenant-1', {});

      expect(result.items).toEqual([
        {
          id: VAC,
          title: 'Accountant',
          candidates: 2,
          upcoming: 2,
          completed: 1,
          nextAt: '2099-02-01T00:00:00.000Z',
        },
      ]);
      expect(result.meta).toEqual({ page: 1, limit: 25, total: 1 });
    });

    it('has no next interview when none is scheduled', async () => {
      prisma.recruitmentVacancy.count.mockResolvedValue(1);
      prisma.recruitmentVacancy.findMany.mockResolvedValue([
        {
          id: VAC,
          title: 'Accountant',
          applications: [
            {
              id: 'c1',
              interviews: [
                {
                  status: RecruitmentInterviewStatus.COMPLETED,
                  scheduledAt: at('2026-01-01'),
                },
              ],
            },
          ],
        },
      ]);

      const [row] = (await service.listVacancies('tenant-1', {})).items;

      expect(row.nextAt).toBeNull();
      expect(row.upcoming).toBe(0);
    });

    it('filters before paginating and caps the page size', async () => {
      prisma.recruitmentVacancy.findMany.mockResolvedValue([]);
      prisma.recruitmentVacancy.count.mockResolvedValue(0);

      await service.listVacancies('tenant-1', {
        search: ' acc ',
        page: 3,
        limit: 500,
      });

      const args = prisma.recruitmentVacancy.findMany.mock.calls[0][0];
      expect(args.where.title).toEqual({
        contains: 'acc',
        mode: 'insensitive',
      });
      expect(args.take).toBe(100);
      expect(args.skip).toBe(200);
    });
  });

  describe('listVacancyCandidates', () => {
    it('does not disclose a job opening from another tenant', async () => {
      prisma.recruitmentVacancy.findFirst.mockResolvedValue(null);

      await expect(
        service.listVacancyCandidates('tenant-1', VAC, {}),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.recruitmentVacancy.findFirst).toHaveBeenCalledWith({
        where: { id: VAC, tenantId: 'tenant-1' },
        select: { id: true, title: true },
      });
      expect(prisma.recruitmentApplication.findMany).not.toHaveBeenCalled();
    });

    it('lists the candidates with interviews and their counts', async () => {
      prisma.recruitmentVacancy.findFirst.mockResolvedValue({
        id: VAC,
        title: 'Accountant',
      });
      prisma.recruitmentApplication.count.mockResolvedValue(1);
      prisma.recruitmentApplication.findMany.mockResolvedValue([
        {
          id: 'c1',
          firstName: 'Ama',
          lastName: 'Mensah',
          interviews: [
            {
              status: RecruitmentInterviewStatus.COMPLETED,
              scheduledAt: at('2026-01-01'),
            },
            {
              status: RecruitmentInterviewStatus.SCHEDULED,
              scheduledAt: at('2099-02-01'),
            },
          ],
        },
      ]);

      const result = await service.listVacancyCandidates('tenant-1', VAC, {
        search: 'ama',
      });

      const args = prisma.recruitmentApplication.findMany.mock.calls[0][0];
      expect(args.where).toEqual(
        expect.objectContaining({
          tenantId: 'tenant-1',
          vacancyId: VAC,
          status: RecruitmentApplicationStatus.SUBMITTED,
          interviews: { some: {} },
        }),
      );
      expect(args.where.OR).toHaveLength(2);
      expect(result.vacancy.title).toBe('Accountant');
      expect(result.items).toEqual([
        {
          id: 'c1',
          firstName: 'Ama',
          lastName: 'Mensah',
          upcoming: 1,
          completed: 1,
          nextAt: '2099-02-01T00:00:00.000Z',
        },
      ]);
    });
  });

  describe('questionBank', () => {
    it('only uses submitted questions for this job opening and tenant', async () => {
      prisma.recruitmentInterviewQuestion.findMany.mockResolvedValue([
        { question: 'Why us?' },
        { question: 'Where in 5 years?' },
      ]);

      const result = await service.questionBank('tenant-1', VAC);

      expect(prisma.recruitmentInterviewQuestion.findMany).toHaveBeenCalledWith(
        {
          where: {
            tenantId: 'tenant-1',
            interviewer: {
              submittedAt: { not: null },
              interview: {
                application: { vacancyId: VAC, tenantId: 'tenant-1' },
              },
            },
          },
          distinct: ['question'],
          select: { question: true },
          orderBy: { question: 'asc' },
          take: 200,
        },
      );
      expect(result).toEqual({
        questions: ['Why us?', 'Where in 5 years?'],
      });
    });
  });
});

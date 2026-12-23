import { z } from 'zod';
import { EmploymentType } from '@work-phelo/types';

// Zod 3 also accepted UTC timestamps without seconds.
const utcDateTimeWithSeconds = z.iso.datetime();
const utcDateTimeWithoutSeconds = z.iso.datetime({ precision: -1 });
const utcDateTime = z
  .string()
  .refine(
    (value) =>
      utcDateTimeWithSeconds.safeParse(value).success ||
      utcDateTimeWithoutSeconds.safeParse(value).success,
    { error: 'Invalid datetime' },
  );

// Preserve Zod 3 UUID-shaped identifier acceptance; do not require RFC variant bits.
export const CreateEmployeeSchema = z.object({
  firstName: z.string().min(1).max(50),
  lastName: z.string().min(1).max(50),
  email: z.email(),
  departmentId: z.guid(),
  jobTitleId: z.guid(),
  managerId: z.guid().optional(),
  employmentType: z.enum(EmploymentType),
  startDate: utcDateTime,
  salary: z.number().positive(),
});

export const CreateLeaveRequestSchema = z.object({
  leaveTypeId: z.guid(),
  startDate: utcDateTime,
  endDate: utcDateTime,
  notes: z.string().max(500).optional(),
});

export type CreateEmployeeDto = z.infer<typeof CreateEmployeeSchema>;
export type CreateLeaveRequestDto = z.infer<typeof CreateLeaveRequestSchema>;

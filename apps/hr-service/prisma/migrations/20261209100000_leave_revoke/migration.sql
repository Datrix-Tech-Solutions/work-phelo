-- AlterTable
ALTER TABLE "hr"."LeaveRequest" ADD COLUMN "approvedByName" TEXT,
ADD COLUMN "rejectedByName" TEXT,
ADD COLUMN "revokedBy" TEXT,
ADD COLUMN "revokedByName" TEXT,
ADD COLUMN "revokedAt" TIMESTAMP(3),
ADD COLUMN "revocationNote" TEXT,
ADD COLUMN "originalEndDate" TIMESTAMP(3),
ADD COLUMN "originalTotalDays" INTEGER;

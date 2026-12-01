-- CreateEnum
CREATE TYPE "hr"."TimeApprovalFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- CreateEnum
CREATE TYPE "hr"."TimeSubmissionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "hr"."TimeApprovalSetting" (
    "tenantId" TEXT NOT NULL,
    "frequency" "hr"."TimeApprovalFrequency" NOT NULL DEFAULT 'WEEKLY',
    "updatedByUserId" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeApprovalSetting_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "hr"."TimeSubmission" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "frequency" "hr"."TimeApprovalFrequency" NOT NULL,
    "periodFrom" DATE NOT NULL,
    "periodTo" DATE NOT NULL,
    "minutes" INTEGER NOT NULL,
    "status" "hr"."TimeSubmissionStatus" NOT NULL DEFAULT 'PENDING',
    "submittedByUserId" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "TimeSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."TimeSubmissionEntry" (
    "submissionId" TEXT NOT NULL,
    "logId" TEXT NOT NULL,

    CONSTRAINT "TimeSubmissionEntry_pkey" PRIMARY KEY ("submissionId","logId")
);

-- CreateIndex
CREATE INDEX "TimeSubmission_tenantId_status_submittedAt_idx" ON "hr"."TimeSubmission"("tenantId", "status", "submittedAt");

-- CreateIndex
CREATE INDEX "TimeSubmission_tenantId_employeeId_submittedAt_idx" ON "hr"."TimeSubmission"("tenantId", "employeeId", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "TimeSubmissionEntry_logId_key" ON "hr"."TimeSubmissionEntry"("logId");

-- AddForeignKey
ALTER TABLE "hr"."TimeSubmission" ADD CONSTRAINT "TimeSubmission_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeSubmissionEntry" ADD CONSTRAINT "TimeSubmissionEntry_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "hr"."TimeSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeSubmissionEntry" ADD CONSTRAINT "TimeSubmissionEntry_logId_fkey" FOREIGN KEY ("logId") REFERENCES "hr"."TimeLog"("id") ON DELETE CASCADE ON UPDATE CASCADE;


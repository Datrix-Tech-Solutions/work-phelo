-- CreateEnum
CREATE TYPE "hr"."RecruitmentInterviewRecommendation" AS ENUM ('PROCEED', 'HOLD', 'REJECT');

-- CreateTable
CREATE TABLE "hr"."RecruitmentInterviewer" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "rating" INTEGER,
    "recommendation" "hr"."RecruitmentInterviewRecommendation",
    "notes" TEXT,
    "submittedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecruitmentInterviewer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."RecruitmentInterviewQuestion" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "interviewerId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "sortOrder" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RecruitmentInterviewQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecruitmentInterviewer_tenantId_interviewId_idx" ON "hr"."RecruitmentInterviewer"("tenantId", "interviewId");

-- CreateIndex
CREATE INDEX "RecruitmentInterviewer_tenantId_employeeId_idx" ON "hr"."RecruitmentInterviewer"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "RecruitmentInterviewer_interviewId_employeeId_key" ON "hr"."RecruitmentInterviewer"("interviewId", "employeeId");

-- CreateIndex
CREATE INDEX "RecruitmentInterviewQuestion_tenantId_interviewerId_sortOrd_idx" ON "hr"."RecruitmentInterviewQuestion"("tenantId", "interviewerId", "sortOrder");

-- CreateIndex
CREATE INDEX "RecruitmentInterviewQuestion_tenantId_question_idx" ON "hr"."RecruitmentInterviewQuestion"("tenantId", "question");

-- AddForeignKey
ALTER TABLE "hr"."RecruitmentInterviewer" ADD CONSTRAINT "RecruitmentInterviewer_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "hr"."RecruitmentInterview"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."RecruitmentInterviewer" ADD CONSTRAINT "RecruitmentInterviewer_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."RecruitmentInterviewQuestion" ADD CONSTRAINT "RecruitmentInterviewQuestion_interviewerId_fkey" FOREIGN KEY ("interviewerId") REFERENCES "hr"."RecruitmentInterviewer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "hr"."TimeBillingMethod" AS ENUM ('PER_PERSON', 'PROJECT_RATE', 'FIXED_FEE');

-- CreateEnum
CREATE TYPE "hr"."TimeTrackingMethod" AS ENUM ('HOURS', 'COST');

-- CreateTable
CREATE TABLE "hr"."TimeProgramme" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sourceProjectId" TEXT,
    "clientId" TEXT,
    "clientName" TEXT,
    "clientSource" "hr"."ProjectClientSource",
    "managerId" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "budget" DECIMAL(15,2) NOT NULL DEFAULT 0,
    "estimatedHours" DECIMAL(9,2) NOT NULL DEFAULT 0,
    "billingMethod" "hr"."TimeBillingMethod" NOT NULL DEFAULT 'PER_PERSON',
    "fixedFee" DECIMAL(15,2),
    "trackingMethod" "hr"."TimeTrackingMethod",
    "trackingHours" DECIMAL(9,2),
    "trackingCost" DECIMAL(15,2),
    "alertPercent" INTEGER NOT NULL DEFAULT 80,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeProgramme_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."TimeProgrammeMember" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "isMember" BOOLEAN NOT NULL DEFAULT true,
    "hourlyRate" DECIMAL(15,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeProgrammeMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."TimeProgrammeActivity" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeProgrammeActivity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."TimeLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "programmeId" TEXT NOT NULL,
    "activityId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."TimeDayLock" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "lockedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimeDayLock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."TimeClientProfile" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "businessType" TEXT,
    "country" TEXT,
    "address" TEXT,
    "contactPerson" TEXT,
    "phone" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TimeClientProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TimeProgramme_tenantId_isArchived_idx" ON "hr"."TimeProgramme"("tenantId", "isArchived");

-- CreateIndex
CREATE INDEX "TimeProgramme_tenantId_clientId_idx" ON "hr"."TimeProgramme"("tenantId", "clientId");

-- CreateIndex
CREATE INDEX "TimeProgramme_tenantId_managerId_idx" ON "hr"."TimeProgramme"("tenantId", "managerId");

-- CreateIndex
CREATE INDEX "TimeProgrammeMember_tenantId_employeeId_idx" ON "hr"."TimeProgrammeMember"("tenantId", "employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "TimeProgrammeMember_programmeId_employeeId_key" ON "hr"."TimeProgrammeMember"("programmeId", "employeeId");

-- CreateIndex
CREATE INDEX "TimeProgrammeActivity_tenantId_programmeId_idx" ON "hr"."TimeProgrammeActivity"("tenantId", "programmeId");

-- CreateIndex
CREATE UNIQUE INDEX "TimeProgrammeActivity_programmeId_nameKey_key" ON "hr"."TimeProgrammeActivity"("programmeId", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "TimeProgrammeActivity_id_programmeId_key" ON "hr"."TimeProgrammeActivity"("id", "programmeId");

-- CreateIndex
CREATE INDEX "TimeLog_tenantId_employeeId_date_idx" ON "hr"."TimeLog"("tenantId", "employeeId", "date");

-- CreateIndex
CREATE INDEX "TimeLog_tenantId_programmeId_date_idx" ON "hr"."TimeLog"("tenantId", "programmeId", "date");

-- CreateIndex
CREATE INDEX "TimeLog_tenantId_date_idx" ON "hr"."TimeLog"("tenantId", "date");

-- CreateIndex
CREATE INDEX "TimeLog_activityId_idx" ON "hr"."TimeLog"("activityId");

-- CreateIndex
CREATE INDEX "TimeDayLock_tenantId_date_idx" ON "hr"."TimeDayLock"("tenantId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TimeDayLock_employeeId_date_key" ON "hr"."TimeDayLock"("employeeId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "TimeClientProfile_tenantId_clientId_key" ON "hr"."TimeClientProfile"("tenantId", "clientId");

-- AddForeignKey
ALTER TABLE "hr"."TimeProgramme" ADD CONSTRAINT "TimeProgramme_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "hr"."Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeProgrammeMember" ADD CONSTRAINT "TimeProgrammeMember_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "hr"."TimeProgramme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeProgrammeMember" ADD CONSTRAINT "TimeProgrammeMember_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeProgrammeActivity" ADD CONSTRAINT "TimeProgrammeActivity_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "hr"."TimeProgramme"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeLog" ADD CONSTRAINT "TimeLog_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeLog" ADD CONSTRAINT "TimeLog_programmeId_fkey" FOREIGN KEY ("programmeId") REFERENCES "hr"."TimeProgramme"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeLog" ADD CONSTRAINT "TimeLog_activityId_programmeId_fkey" FOREIGN KEY ("activityId", "programmeId") REFERENCES "hr"."TimeProgrammeActivity"("id", "programmeId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."TimeDayLock" ADD CONSTRAINT "TimeDayLock_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A stretch of time stays within its day and ends after it starts (Prisma can't express this).
ALTER TABLE "hr"."TimeLog" ADD CONSTRAINT "TimeLog_minutes_check"
    CHECK ("startMinute" >= 0 AND "endMinute" > "startMinute" AND "endMinute" <= 1439);

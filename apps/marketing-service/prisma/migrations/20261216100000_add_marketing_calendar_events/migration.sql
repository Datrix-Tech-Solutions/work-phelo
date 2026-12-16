CREATE TABLE "marketing"."MarketingCalendarEvent" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "appointmentId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" "marketing"."MarketingCalendarProvider" NOT NULL,
  "externalEventId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "MarketingCalendarEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketingCalendarEvent_appointmentId_userId_key"
  ON "marketing"."MarketingCalendarEvent"("appointmentId", "userId");

CREATE INDEX "MarketingCalendarEvent_tenantId_userId_idx"
  ON "marketing"."MarketingCalendarEvent"("tenantId", "userId");

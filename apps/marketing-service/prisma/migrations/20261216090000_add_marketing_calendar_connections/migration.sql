CREATE TYPE "marketing"."MarketingCalendarProvider" AS ENUM ('GOOGLE', 'MICROSOFT');

CREATE TABLE "marketing"."MarketingCalendarConnection" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "provider" "marketing"."MarketingCalendarProvider" NOT NULL,
  "accountEmail" TEXT,
  "accessToken" TEXT NOT NULL,
  "refreshToken" TEXT NOT NULL,
  "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "MarketingCalendarConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MarketingCalendarConnection_tenantId_userId_key"
  ON "marketing"."MarketingCalendarConnection"("tenantId", "userId");

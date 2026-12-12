BEGIN;
CREATE TABLE "w_auth"."AnalyticsReport" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "type" TEXT NOT NULL,
  "schemaVersion" INTEGER NOT NULL DEFAULT 1,
  "definition" JSONB NOT NULL,
  "createdBy" TEXT NOT NULL,
  "createdByName" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AnalyticsReport_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AnalyticsReport_tenantId_name_key" ON "w_auth"."AnalyticsReport" ("tenantId", "name");
CREATE INDEX "AnalyticsReport_tenantId_updatedAt_idx" ON "w_auth"."AnalyticsReport" ("tenantId", "updatedAt");
COMMIT;

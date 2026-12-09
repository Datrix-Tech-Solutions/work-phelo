-- Vehicle maintenance and repair history with costs, plus an optional service interval.
-- Additive only: a new enum, a new table and one nullable column.
CREATE TYPE "marketing"."MarketingFleetServiceKind" AS ENUM ('MAINTENANCE', 'REPAIR');

ALTER TABLE "marketing"."MarketingFleetVehicle"
  ADD COLUMN "maintenanceIntervalMonths" INTEGER;

CREATE TABLE "marketing"."MarketingFleetServiceRecord" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "kind" "marketing"."MarketingFleetServiceKind" NOT NULL,
  "serviceDate" DATE NOT NULL,
  "cost" DECIMAL(14,2) NOT NULL,
  "description" TEXT,
  "vendor" TEXT,
  "odometer" INTEGER,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingFleetServiceRecord_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MarketingFleetServiceRecord_tenantId_assetId_serviceDate_idx"
  ON "marketing"."MarketingFleetServiceRecord"("tenantId", "assetId", "serviceDate");
CREATE INDEX "MarketingFleetServiceRecord_tenantId_assetId_kind_idx"
  ON "marketing"."MarketingFleetServiceRecord"("tenantId", "assetId", "kind");

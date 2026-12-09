-- The service interval gains a unit (days, weeks or months). Existing intervals were months.
CREATE TYPE "marketing"."MarketingFleetIntervalUnit" AS ENUM ('DAYS', 'WEEKS', 'MONTHS');

ALTER TABLE "marketing"."MarketingFleetVehicle"
  RENAME COLUMN "maintenanceIntervalMonths" TO "maintenanceIntervalValue";
ALTER TABLE "marketing"."MarketingFleetVehicle"
  ADD COLUMN "maintenanceIntervalUnit" "marketing"."MarketingFleetIntervalUnit";

UPDATE "marketing"."MarketingFleetVehicle"
  SET "maintenanceIntervalUnit" = 'MONTHS'
  WHERE "maintenanceIntervalValue" IS NOT NULL;

-- Who works in each warehouse. Adds only: no existing row changes.
ALTER TABLE "inventory"."StockLocation" ADD COLUMN "managerUserId" TEXT;

CREATE TABLE "inventory"."StockLocationStaff" (
  "tenantId" TEXT NOT NULL,
  "locationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockLocationStaff_pkey" PRIMARY KEY ("tenantId", "locationId", "userId")
);

CREATE INDEX "StockLocationStaff_tenantId_userId_idx"
  ON "inventory"."StockLocationStaff" ("tenantId", "userId");

CREATE INDEX "StockLocation_tenantId_managerUserId_idx"
  ON "inventory"."StockLocation" ("tenantId", "managerUserId");

ALTER TABLE "inventory"."StockLocationStaff"
  ADD CONSTRAINT "StockLocationStaff_tenantId_locationId_fkey"
  FOREIGN KEY ("tenantId", "locationId")
  REFERENCES "inventory"."StockLocation" ("tenantId", "id")
  ON DELETE CASCADE ON UPDATE CASCADE;

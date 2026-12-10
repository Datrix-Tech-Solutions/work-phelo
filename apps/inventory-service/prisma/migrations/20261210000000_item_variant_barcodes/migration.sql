-- System-generated barcodes for items and variants. Adds only: no existing row changes.
-- Unique per tenant when set (PostgreSQL allows many NULLs in a unique index).
ALTER TABLE "inventory"."InventoryItem" ADD COLUMN "barcode" TEXT;
ALTER TABLE "inventory"."ItemVariant" ADD COLUMN "barcode" TEXT;

CREATE UNIQUE INDEX "InventoryItem_tenantId_barcode_key"
  ON "inventory"."InventoryItem" ("tenantId", "barcode");

CREATE UNIQUE INDEX "ItemVariant_tenantId_barcode_key"
  ON "inventory"."ItemVariant" ("tenantId", "barcode");

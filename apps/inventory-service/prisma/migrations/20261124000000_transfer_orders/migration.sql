-- Transfer orders: stock moves between warehouses in steps (approve, dispatch, receive).
-- Additive only: existing movements and transfers are untouched.
CREATE TYPE "inventory"."StockTransferStatus" AS ENUM (
  'PENDING_APPROVAL', 'APPROVED', 'IN_TRANSIT', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED', 'REJECTED'
);

CREATE TABLE "inventory"."StockTransfer" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "transferDate" DATE NOT NULL,
  "sourceLocationId" TEXT NOT NULL,
  "destinationLocationId" TEXT NOT NULL,
  "notes" TEXT,
  "status" "inventory"."StockTransferStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "createdBy" TEXT NOT NULL,
  "approvedBy" TEXT,
  "approvedAt" TIMESTAMP(3),
  "rejectedBy" TEXT,
  "rejectedAt" TIMESTAMP(3),
  "rejectionReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "StockTransfer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockTransfer_locations_differ" CHECK ("sourceLocationId" <> "destinationLocationId")
);

CREATE TABLE "inventory"."StockTransferLine" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "transferId" TEXT NOT NULL,
  "itemId" TEXT NOT NULL,
  "variantName" TEXT,
  "requestedQuantity" DECIMAL(18,4) NOT NULL,
  "dispatchedQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "receivedQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "damagedQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "missingQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  CONSTRAINT "StockTransferLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockTransferLine_quantities_valid" CHECK (
    "requestedQuantity" > 0 AND "dispatchedQuantity" >= 0 AND "dispatchedQuantity" <= "requestedQuantity"
    AND "receivedQuantity" >= 0 AND "damagedQuantity" >= 0 AND "missingQuantity" >= 0
    AND "receivedQuantity" + "damagedQuantity" + "missingQuantity" <= "dispatchedQuantity"
  )
);

CREATE TABLE "inventory"."StockTransferPart" (
  "id" TEXT NOT NULL,
  "tenantId" TEXT NOT NULL,
  "lineId" TEXT NOT NULL,
  "lotId" TEXT,
  "quantity" DECIMAL(18,4) NOT NULL,
  "settledQuantity" DECIMAL(18,4) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StockTransferPart_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "StockTransferPart_quantities_valid" CHECK (
    "quantity" > 0 AND "settledQuantity" >= 0 AND "settledQuantity" <= "quantity"
  )
);

CREATE UNIQUE INDEX "StockTransfer_tenantId_id_key" ON "inventory"."StockTransfer"("tenantId", "id");
CREATE UNIQUE INDEX "StockTransfer_tenantId_reference_key" ON "inventory"."StockTransfer"("tenantId", "reference");
CREATE INDEX "StockTransfer_tenantId_createdAt_id_idx" ON "inventory"."StockTransfer"("tenantId", "createdAt", "id");
CREATE INDEX "StockTransfer_tenantId_sourceLocationId_idx" ON "inventory"."StockTransfer"("tenantId", "sourceLocationId");
CREATE INDEX "StockTransfer_tenantId_destinationLocationId_idx" ON "inventory"."StockTransfer"("tenantId", "destinationLocationId");
CREATE UNIQUE INDEX "StockTransferLine_tenantId_id_key" ON "inventory"."StockTransferLine"("tenantId", "id");
CREATE INDEX "StockTransferLine_tenantId_transferId_idx" ON "inventory"."StockTransferLine"("tenantId", "transferId");
CREATE INDEX "StockTransferLine_tenantId_itemId_idx" ON "inventory"."StockTransferLine"("tenantId", "itemId");
CREATE UNIQUE INDEX "StockTransferPart_tenantId_id_key" ON "inventory"."StockTransferPart"("tenantId", "id");
CREATE INDEX "StockTransferPart_tenantId_lineId_idx" ON "inventory"."StockTransferPart"("tenantId", "lineId");
CREATE INDEX "StockTransferPart_tenantId_lotId_idx" ON "inventory"."StockTransferPart"("tenantId", "lotId");

ALTER TABLE "inventory"."StockTransfer"
  ADD CONSTRAINT "StockTransfer_source_fkey" FOREIGN KEY ("tenantId", "sourceLocationId")
    REFERENCES "inventory"."StockLocation"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "StockTransfer_destination_fkey" FOREIGN KEY ("tenantId", "destinationLocationId")
    REFERENCES "inventory"."StockLocation"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory"."StockTransferLine"
  ADD CONSTRAINT "StockTransferLine_transfer_fkey" FOREIGN KEY ("tenantId", "transferId")
    REFERENCES "inventory"."StockTransfer"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "StockTransferLine_item_fkey" FOREIGN KEY ("tenantId", "itemId")
    REFERENCES "inventory"."InventoryItem"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory"."StockTransferPart"
  ADD CONSTRAINT "StockTransferPart_line_fkey" FOREIGN KEY ("tenantId", "lineId")
    REFERENCES "inventory"."StockTransferLine"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "StockTransferPart_lot_fkey" FOREIGN KEY ("tenantId", "lotId")
    REFERENCES "inventory"."StockLot"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The transfer order a movement row belongs to.
ALTER TABLE "inventory"."StockMovement" ADD COLUMN "stockTransferId" TEXT;
CREATE INDEX "StockMovement_tenantId_stockTransferId_idx" ON "inventory"."StockMovement"("tenantId", "stockTransferId");
ALTER TABLE "inventory"."StockMovement"
  ADD CONSTRAINT "StockMovement_stockTransfer_fkey" FOREIGN KEY ("tenantId", "stockTransferId")
    REFERENCES "inventory"."StockTransfer"("tenantId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

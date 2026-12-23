-- CreateTable
CREATE TABLE "inventory"."InventorySettings" (
    "tenantId" TEXT NOT NULL,
    "requireApprovalCode" BOOLEAN NOT NULL DEFAULT true,
    "updatedBy" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventorySettings_pkey" PRIMARY KEY ("tenantId")
);

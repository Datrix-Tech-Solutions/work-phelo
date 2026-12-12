BEGIN;

-- Append revisions instead of overwriting enrollment history. Deny edits to runtime.
CREATE TABLE ai."AiDevTenantEnrollment" (
    "tenantId" TEXT NOT NULL CHECK (length("tenantId") BETWEEN 1 AND 128),
    "revision" INTEGER NOT NULL CHECK ("revision" > 0),
    "status" TEXT NOT NULL CHECK ("status" IN ('enabled', 'disabled', 'suspended')),
    "budgetMicros" INTEGER NOT NULL CHECK ("budgetMicros" BETWEEN 1 AND 100000),
    "changeRef" VARCHAR(128) NOT NULL CHECK (length(trim("changeRef")) > 0),
    "changedBy" TEXT NOT NULL DEFAULT current_user,
    "changedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AiDevTenantEnrollment_pkey" PRIMARY KEY ("tenantId", "revision")
);

-- Legacy reservations have no attribution row and remain in the global ledger.
CREATE TABLE ai."AiDevTenantReservation" (
    "operationId" VARCHAR(64) NOT NULL,
    "tenantId" TEXT NOT NULL,
    "enrollmentRevision" INTEGER NOT NULL,
    CONSTRAINT "AiDevTenantReservation_pkey" PRIMARY KEY ("operationId"),
    CONSTRAINT "AiDevTenantReservation_attempt_fkey" FOREIGN KEY ("operationId")
      REFERENCES ai."AiDevPilotAttempt" ("operationId") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "AiDevTenantReservation_enrollment_fkey" FOREIGN KEY ("tenantId", "enrollmentRevision")
      REFERENCES ai."AiDevTenantEnrollment" ("tenantId", "revision") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX "AiDevTenantReservation_tenant_idx" ON ai."AiDevTenantReservation" ("tenantId");

REVOKE ALL ON ai."AiDevTenantEnrollment", ai."AiDevTenantReservation" FROM PUBLIC;

COMMIT;

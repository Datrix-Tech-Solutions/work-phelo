ALTER TYPE "ai"."AiMessageRole" ADD VALUE 'ASSISTANT';

CREATE TABLE "ai"."AiDevPilotAttempt" (
    "operationId" VARCHAR(64) NOT NULL,
    "policyRevision" INTEGER NOT NULL CHECK ("policyRevision" > 0),
    "costMicros" INTEGER NOT NULL CHECK ("costMicros" > 0),
    "claimedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "inFlightUntil" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "inputTokens" INTEGER CHECK ("inputTokens" >= 0),
    "outputTokens" INTEGER CHECK ("outputTokens" >= 0),
    "providerRequestId" VARCHAR(128),
    "providerResponseId" VARCHAR(128),
    CONSTRAINT "AiDevPilotAttempt_pkey" PRIMARY KEY ("operationId")
);

-- Repeating budgets: each period stays its own Budget row; a series links them together.
ALTER TABLE "accounting"."Budget"
  ADD COLUMN "repeats" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "seriesId" TEXT;

-- One period per start date within a series (nulls are distinct, so one-off budgets are unaffected).
CREATE UNIQUE INDEX "Budget_tenantId_seriesId_startDate_key"
  ON "accounting"."Budget"("tenantId", "seriesId", "startDate");

CREATE INDEX "Budget_tenantId_seriesId_idx" ON "accounting"."Budget"("tenantId", "seriesId");

BEGIN;
-- Reports saved before this stay visible to everyone, as they always were; new ones start private.
ALTER TABLE "w_auth"."AnalyticsReport" ADD COLUMN "visibility" TEXT NOT NULL DEFAULT 'EVERYONE';
ALTER TABLE "w_auth"."AnalyticsReport" ALTER COLUMN "visibility" SET DEFAULT 'PRIVATE';
COMMIT;

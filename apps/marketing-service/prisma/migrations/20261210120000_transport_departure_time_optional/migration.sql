-- A transport request no longer needs a departure time. When one is not given, the trip is held
-- for the whole travel day, and the real departure time is filled in when the trip is started.
-- Only loosens the column: existing rows keep their values.
ALTER TABLE "marketing"."MarketingTransportRequest"
  ALTER COLUMN "departureTime" DROP NOT NULL;

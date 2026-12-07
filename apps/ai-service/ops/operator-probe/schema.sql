-- Apply once, as database owner, to a dedicated probe database.
BEGIN;
CREATE SCHEMA operator_probe;

CREATE TABLE operator_probe.activation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  enabled boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  budget_micros bigint NOT NULL CHECK (budget_micros BETWEEN 1 AND 9007199254740991)
);

CREATE FUNCTION operator_probe.only_disable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.enabled OR NEW.fingerprint IS DISTINCT FROM OLD.fingerprint
    OR NEW.expires_at IS DISTINCT FROM OLD.expires_at
    OR NEW.budget_micros IS DISTINCT FROM OLD.budget_micros THEN
    RAISE EXCEPTION 'Probe activation can only be disabled';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER activation_only_disable BEFORE UPDATE ON operator_probe.activation
FOR EACH ROW EXECUTE FUNCTION operator_probe.only_disable();

CREATE TABLE operator_probe.attempt (
  singleton boolean NOT NULL UNIQUE DEFAULT true REFERENCES operator_probe.activation,
  operation_id text PRIMARY KEY,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  fence uuid NOT NULL UNIQUE,
  hold_micros bigint NOT NULL CHECK (hold_micros BETWEEN 1 AND 9007199254740991),
  claimed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  bindings jsonb NOT NULL,
  outcome jsonb,
  reconciled_at timestamptz,
  verified_cost_micros bigint,
  reconciliation_reference text,
  CHECK (
    (reconciled_at IS NULL AND verified_cost_micros IS NULL AND reconciliation_reference IS NULL)
    OR (reconciled_at IS NOT NULL AND verified_cost_micros IS NOT NULL
      AND verified_cost_micros BETWEEN 0 AND hold_micros
      AND reconciliation_reference IS NOT NULL
      AND reconciliation_reference ~ '^[A-Za-z0-9._:-]{1,128}$')
  )
);
CREATE FUNCTION operator_probe.preserve_evidence() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.singleton IS DISTINCT FROM OLD.singleton OR NEW.operation_id IS DISTINCT FROM OLD.operation_id
    OR NEW.fingerprint IS DISTINCT FROM OLD.fingerprint OR NEW.fence IS DISTINCT FROM OLD.fence
    OR NEW.hold_micros IS DISTINCT FROM OLD.hold_micros OR NEW.bindings IS DISTINCT FROM OLD.bindings
    OR NEW.claimed_at IS DISTINCT FROM OLD.claimed_at
    OR (OLD.outcome IS NOT NULL AND NEW.outcome IS DISTINCT FROM OLD.outcome)
    OR (OLD.reconciled_at IS NOT NULL AND (
      NEW.reconciled_at IS DISTINCT FROM OLD.reconciled_at
      OR NEW.verified_cost_micros IS DISTINCT FROM OLD.verified_cost_micros
      OR NEW.reconciliation_reference IS DISTINCT FROM OLD.reconciliation_reference
    )) THEN
    RAISE EXCEPTION 'Probe evidence is immutable once recorded';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER attempt_preserve_evidence BEFORE UPDATE ON operator_probe.attempt
FOR EACH ROW EXECUTE FUNCTION operator_probe.preserve_evidence();
COMMIT;

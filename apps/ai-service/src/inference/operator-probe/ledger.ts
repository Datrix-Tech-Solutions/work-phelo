import { grantMessage, type OperatorProbeGrant } from './grant';
import type { Prisma, PrismaClient } from '../../../prisma/generated/client';

interface Activation {
  readonly fingerprint: string;
  readonly enabled: boolean;
  readonly expires_at: Date;
  readonly db_now: Date;
  readonly budget_micros: bigint;
}

export interface ProbeClaim {
  readonly operationId: string;
  readonly fingerprint: string;
  readonly fence: string;
  readonly bindings: Readonly<OperatorProbeGrant>;
  readonly holdMicros: number;
  readonly deadlineAtMs: number;
}

export interface ProbeOutcome {
  readonly submission: 'NOT_SUBMITTED' | 'UNKNOWN' | 'RESPONSE_RECEIVED';
  readonly providerResponse: boolean;
  readonly structuredOutput: boolean;
  readonly exactAnswer: boolean;
  readonly usage:
    | { readonly status: 'unknown' }
    | {
        readonly status: 'reported';
        readonly inputTokens: number;
        readonly outputTokens: number;
      };
  readonly cost: 'unknown';
  readonly code?: string;
  readonly requestId?: string;
  readonly responseId?: string;
}

const transactionLimits = { maxWait: 1_000, timeout: 2_000 };

function active(row: Activation | undefined, claim: ProbeClaim): boolean {
  return (
    !!row &&
    row.enabled &&
    row.fingerprint === claim.fingerprint &&
    row.db_now.getTime() < Math.min(row.expires_at.getTime(), claim.deadlineAtMs)
  );
}

async function lockActivation(tx: Prisma.TransactionClient) {
  const [locked] = await tx.$queryRaw<Omit<Activation, 'db_now'>[]>`
    SELECT fingerprint, enabled, expires_at, budget_micros
    FROM operator_probe.activation WHERE singleton FOR UPDATE
  `;
  if (!locked) return undefined;
  // Read time after any wait for the lock.
  const [clock] = await tx.$queryRaw<{ db_now: Date }[]>`SELECT clock_timestamp() AS db_now`;
  return { ...locked, db_now: clock.db_now };
}

export function createProbeLedger(db: PrismaClient) {
  const acknowledged = new WeakSet<ProbeClaim>();
  return {
    async isActive(claim: ProbeClaim) {
      return db.$transaction(
        async (tx) => active(await lockActivation(tx), claim),
        transactionLimits,
      );
    },

    async reserve(claim: ProbeClaim): Promise<boolean> {
      try {
        const committed = await db.$transaction(async (tx) => {
          const activation = await lockActivation(tx);
          if (
            !activation ||
            !active(activation, claim) ||
            !Number.isSafeInteger(claim.holdMicros) ||
            claim.holdMicros <= 0 ||
            activation.budget_micros < BigInt(claim.holdMicros)
          )
            return false;

          const inserted = await tx.$executeRaw`
            INSERT INTO operator_probe.attempt (operation_id, fingerprint, fence, hold_micros, bindings)
            VALUES (${claim.operationId}, ${claim.fingerprint}, ${claim.fence}::uuid, ${claim.holdMicros},
              ${grantMessage(claim.bindings)}::jsonb)
            ON CONFLICT DO NOTHING
          `;
          return inserted === 1;
        }, transactionLimits);
        if (committed) acknowledged.add(claim);
        return committed;
      } catch {
        // The server may have committed. Never infer a rollback from a lost acknowledgement.
        return false;
      }
    },

    async atSubmission(claim: ProbeClaim, signal: AbortSignal, start: () => void) {
      if (!acknowledged.delete(claim) || signal.aborted) return;
      await db.$transaction(async (tx) => {
        const activation = await lockActivation(tx);
        if (!activation || !active(activation, claim) || signal.aborted) return;
        const [owned] = await tx.$queryRaw<{ operation_id: string }[]>`
          SELECT operation_id FROM operator_probe.attempt
          WHERE operation_id = ${claim.operationId} AND fingerprint = ${claim.fingerprint}
            AND fence = ${claim.fence}::uuid AND hold_micros = ${claim.holdMicros}
            AND outcome IS NULL
          FOR UPDATE
        `;
        if (!owned || signal.aborted) return;
        const [clock] = await tx.$queryRaw<{ db_now: Date }[]>`SELECT clock_timestamp() AS db_now`;
        if (active({ ...activation, db_now: clock.db_now }, claim) && !signal.aborted) start();
      }, transactionLimits);
    },

    async recordOutcome(claim: ProbeClaim, outcome: ProbeOutcome) {
      const rows = await db.$executeRaw`
        UPDATE operator_probe.attempt SET outcome = ${JSON.stringify(outcome)}::jsonb
        WHERE operation_id = ${claim.operationId} AND fence = ${claim.fence}::uuid
          AND fingerprint = ${claim.fingerprint} AND outcome IS NULL
      `;
      return rows === 1;
    },
  };
}

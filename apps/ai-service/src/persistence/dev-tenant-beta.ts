import type { Prisma } from '../../prisma/generated/client';

export type DevEnrollment = {
  status: 'enabled' | 'disabled' | 'suspended';
  revision: number;
  budgetMicros: number;
};

export async function readDevEnrollment(
  tx: Prisma.TransactionClient,
  tenantId: string,
): Promise<DevEnrollment | undefined> {
  const [enrollment] = await tx.$queryRaw<DevEnrollment[]>`
    SELECT "status", "revision", "budgetMicros"
    FROM ai."AiDevTenantEnrollment" WHERE "tenantId" = ${tenantId}
    ORDER BY "revision" DESC LIMIT 1
  `;
  return enrollment;
}

export async function readDevBudget(tx: Prisma.TransactionClient, tenantId: string) {
  const [usage] = await tx.$queryRaw<
    {
      held: bigint;
      tenantHeld: bigint;
      inflight: boolean;
      revision: number;
    }[]
  >`
    SELECT COALESCE(SUM(a."costMicros"), 0)::bigint AS held,
      COALESCE(SUM(a."costMicros") FILTER (WHERE t."tenantId" = ${tenantId}), 0)::bigint AS "tenantHeld",
      COALESCE(bool_or(
        (t."tenantId" IS NULL OR t."tenantId" = ${tenantId}) AND
        a."completedAt" IS NULL AND a."inFlightUntil" > clock_timestamp()
      ), false) AS inflight,
      COALESCE(MAX(a."policyRevision"), 0) AS revision
    FROM ai."AiDevPilotAttempt" a LEFT JOIN ai."AiDevTenantReservation" t USING ("operationId")
  `;
  return usage;
}

export function budgetAllows(
  usage: { held: bigint; tenantHeld: bigint },
  globalLimit: number,
  tenantLimit: number,
  cost: number,
) {
  return (
    usage.held + BigInt(cost) <= BigInt(globalLimit) &&
    usage.tenantHeld + BigInt(cost) <= BigInt(tenantLimit)
  );
}

/** Management, reservation and final admission serialize on this same database lock. */
export async function lockDevBudget(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended('workphelo.ai.dev-live-budget.v1', 0))::text`;
}

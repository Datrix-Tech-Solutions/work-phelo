import { Injectable } from '@nestjs/common';
import { InternalServiceClient } from '@work-phelo/internal-auth';

export interface ApprovalSubject {
  userId: string;
  action: string;
  subjectId: string;
  subjectVersion: string;
}

/** Typed wrapper over auth-service's internal approval codes. */
@Injectable()
export class ApprovalCodeClient {
  private readonly http = new InternalServiceClient({
    serviceName: 'inventory-service',
    targetName: 'auth-service',
    baseUrl: process.env.AUTH_SERVICE_URL,
    timeoutMs: Number(process.env.AUTH_SERVICE_TIMEOUT_MS),
  });

  start(tenantId: string, body: ApprovalSubject & { subject: string }) {
    return this.http.post<
      { ok: true; challengeToken: string; maskedEmail: string } | { ok: false; reason: 'LIMIT' }
    >(`/internal/tenants/${tenantId}/approval-challenges`, { body });
  }

  verify(tenantId: string, body: ApprovalSubject & { challengeToken: string; code: string }) {
    return this.http.post<
      | { ok: true }
      | { ok: false; reason: 'EXPIRED' }
      | { ok: false; reason: 'WRONG_CODE'; attemptsLeft: number }
    >(`/internal/tenants/${tenantId}/approval-challenges/verify`, { body });
  }
}

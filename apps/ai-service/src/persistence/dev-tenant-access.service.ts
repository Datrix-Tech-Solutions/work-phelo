import { Injectable } from '@nestjs/common';
import { DevLivePilotPolicy, isDevPilotPrincipal } from '../config/runtime-env';
import { DEV_LIVE_HOLD_MICROS } from '../inference/dev-live-pilot.service';
import { AiDatabaseService } from './ai-database.service';
import { budgetAllows, readDevBudget, readDevEnrollment } from './dev-tenant-beta';

@Injectable()
export class DevTenantAccessService {
  constructor(private readonly database: AiDatabaseService) {}

  async isEnrolled(tenantId: string, deadline: number) {
    return this.database.transaction(
      async (tx) => (await readDevEnrollment(tx, tenantId))?.status === 'enabled',
      deadline,
    );
  }

  async status(policy: DevLivePilotPolicy, tenantId: string, userId: string) {
    try {
      return await this.database.transaction(async (tx) => {
        const enrollment = await readDevEnrollment(tx, tenantId);
        if (!enrollment) return 'not_enrolled';
        if (enrollment.status !== 'enabled') return 'temporarily_disabled';
        if (!isDevPilotPrincipal(policy, tenantId, userId)) return 'not_permitted';
        const usage = await readDevBudget(tx, tenantId);
        if (usage.revision > policy.revision) return 'temporarily_disabled';
        return budgetAllows(
          usage,
          policy.budgetMicros,
          enrollment.budgetMicros,
          DEV_LIVE_HOLD_MICROS,
        )
          ? 'available'
          : 'budget_exhausted';
      });
    } catch {
      return 'temporarily_disabled';
    }
  }
}

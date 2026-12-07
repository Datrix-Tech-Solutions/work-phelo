import { Injectable } from '@nestjs/common';
import { InternalServiceClient } from '@work-phelo/internal-auth';

export interface DirectoryUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  status: string;
}

/** Typed wrapper over auth-service's internal user lookups. */
@Injectable()
export class AuthDirectoryClient {
  private readonly http = new InternalServiceClient({
    serviceName: 'inventory-service',
    targetName: 'auth-service',
    baseUrl: process.env.AUTH_SERVICE_URL,
    timeoutMs: Number(process.env.AUTH_SERVICE_TIMEOUT_MS),
  });

  /** Users holding at least one inventory permission. */
  inventoryUsers(tenantId: string) {
    return this.http.get<DirectoryUser[]>(`/internal/tenants/${tenantId}/module-users`, {
      query: { module: 'OPERATIONS', resourcePrefix: 'operations.inventory.' },
    });
  }

  /** Names of specific users, whatever permissions they hold now. */
  names(tenantId: string, userIds: string[]) {
    return this.http.get<Pick<DirectoryUser, 'id' | 'firstName' | 'lastName'>[]>(
      `/internal/tenants/${tenantId}/users`,
      { query: { ids: userIds.join(',') } },
    );
  }
}

export interface User {
  id: string;
  email: string;
  role: 'SUPER_ADMIN' | 'TENANT_ADMIN' | 'EMPLOYEE';
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  firstName: string;
  lastName?: string;
  avatarUrl?: string | null;
  moduleConfig?: Record<string, boolean>;
  featureConfig?: Record<string, Record<string, boolean>>;
  labelConfig?: Record<string, string>;
}

export interface AuthState {
  user: User | null;
  isLoading: boolean;
  isAuthenticated: boolean;
}

export interface LoginPayload {
  email: string;
  password: string;
  tenantSlug?: string;
}

/** Returned by login when a code has been emailed and must be entered first. */
export interface LoginChallenge {
  requiresMfa: true;
  challengeToken: string;
  maskedEmail: string;
}

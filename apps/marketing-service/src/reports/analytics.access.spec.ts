import 'reflect-metadata';
import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { AnalyticsController } from './analytics.controller';

const guard = new PermissionsGuard(new Reflector());

const attempt = (
  route: 'getCatalog' | 'run' | 'employees',
  permissions: string[],
  role = 'EMPLOYEE',
) =>
  guard.canActivate({
    getHandler: () => AnalyticsController.prototype[route],
    getClass: () => AnalyticsController,
    switchToHttp: () => ({
      getRequest: () => ({
        user: { id: 'me', tenantId: 'tenant-a', role, permissions },
      }),
    }),
  } as unknown as ExecutionContext);

describe.each(['getCatalog', 'run', 'employees'] as const)(
  'analytics %s',
  (route) => {
    it('is closed without Analytics access, whatever else is held', () => {
      expect(() =>
        attempt(route, [
          'marketing.prospects.all:VIEW',
          'marketing.clients.all:VIEW',
        ]),
      ).toThrow(ForbiddenException);
    });

    it('is open to Analytics access and to admins', () => {
      expect(attempt(route, ['hr.reports:VIEW'])).toBe(true);
      expect(attempt(route, [], 'TENANT_ADMIN')).toBe(true);
    });
  },
);

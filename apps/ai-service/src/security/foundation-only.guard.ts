import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request, Response } from 'express';
import { HealthController } from '../health/health.controller';
import { EligibilityController } from '../eligibility/eligibility.controller';
import { GuidanceController } from '../guidance/guidance.controller';
import { TrustedAuthGuard } from '../auth/trusted-auth.guard';
import { ConversationAuthorizationService } from './conversation-authorization.service';

// Handler identity is checked as well as the exact verb/path. No reusable Public decorator.
const probes = Object.freeze([
  Object.freeze({
    handler: Object.getOwnPropertyDescriptor(HealthController.prototype, 'health')
      ?.value as unknown,
    path: '/api/health',
  }),
  Object.freeze({
    handler: Object.getOwnPropertyDescriptor(HealthController.prototype, 'ready')?.value as unknown,
    path: '/api/ready',
  }),
]);
const authenticatedReads = Object.freeze([
  Object.freeze({
    controller: EligibilityController,
    handler: Object.getOwnPropertyDescriptor(EligibilityController.prototype, 'eligibility')
      ?.value as unknown,
    path: '/api/eligibility',
  }),
  Object.freeze({
    controller: GuidanceController,
    handler: Object.getOwnPropertyDescriptor(GuidanceController.prototype, 'guidance')
      ?.value as unknown,
    path: '/api/guidance',
  }),
]);

@Injectable()
export class FoundationOnlyGuard implements CanActivate {
  constructor(
    private readonly authentication: TrustedAuthGuard,
    private readonly conversations: ConversationAuthorizationService,
  ) {}

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    if (
      context.getClass() === HealthController &&
      req.method === 'GET' &&
      probes.some((probe) => probe.handler === context.getHandler() && probe.path === req.path)
    ) {
      return true;
    }
    if (
      req.method === 'GET' &&
      authenticatedReads.some(
        ({ controller, handler, path }) =>
          context.getClass() === controller &&
          context.getHandler() === handler &&
          req.path === path,
      )
    ) {
      context.switchToHttp().getResponse<Response>().setHeader('Cache-Control', 'no-store');
      return this.authentication.canActivate(context);
    }
    return this.conversations.authorize(context);
  }
}

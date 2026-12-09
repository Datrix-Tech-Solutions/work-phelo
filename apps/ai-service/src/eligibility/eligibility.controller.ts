import { Controller, Get, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { TrustedContextService } from '../auth/trusted-context.service';
import { DevLivePilotPolicy, isDevPilotPrincipal } from '../config/runtime-env';
import { matchesDevPilotEnvelope } from '../inference/dev-live-pilot.service';
import { PRODUCT_GUIDANCE_CATALOG } from '../inference/demo-guidance';
import { DEMO_DISCLAIMER, DEMO_GUIDANCE } from '../inference/demo-guidance';

@Controller()
export class EligibilityController {
  constructor(
    private readonly config: ConfigService,
    private readonly trusted: TrustedContextService,
  ) {}
  // Authentication is enforced by the global exact-handler policy, not an optional decorator.
  @Get('eligibility')
  eligibility(@Req() request: Request) {
    const policy = this.config.get<DevLivePilotPolicy>('AI_DEV_LIVE_PILOT_POLICY');
    if (this.config.get<boolean>('AI_DEV_LIVE_PILOT_ENABLED') === true && policy) {
      const { tenantId, id } = this.trusted.verifyRequest(request);
      if (isDevPilotPrincipal(policy, tenantId, id)) {
        const questions = PRODUCT_GUIDANCE_CATALOG.entries
          .filter(
            ({ id, question }) =>
              policy.entries.some((entry) => entry.entryId === id) &&
              matchesDevPilotEnvelope(policy, question),
          )
          .map(({ question }) => question);
        if (questions.length)
          return { eligible: true, inferenceAvailable: true, livePilot: { questions } };
      }
    }
    const demo =
      this.config.get<unknown>('AI_INTERNAL_DEMO_ENABLED') === true &&
      ['development', 'test'].includes(this.config.get<string>('NODE_ENV') ?? '') &&
      this.config.get<string>('AI_RUNTIME_SCOPE') === 'isolated-demo';
    return {
      eligible: true,
      inferenceAvailable: false,
      ...(demo
        ? {
            demo: {
              configured: true,
              mode: 'scripted-demo',
              disclaimer: DEMO_DISCLAIMER,
              questions: Object.keys(DEMO_GUIDANCE),
            },
          }
        : {}),
    };
  }
}

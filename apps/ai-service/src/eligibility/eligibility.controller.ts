import { Controller, Get, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { TrustedContextService } from '../auth/trusted-context.service';
import { DevLivePilotPolicy, isDevPilotPrincipal } from '../config/runtime-env';
import { guidanceTopics } from '../inference/dev-contextual-guidance';
import { matchesDevPilotEnvelope } from '../inference/dev-live-pilot.service';
import {
  followUpTopic,
  listDevLiveGuidance,
  listDevLiveQuestionAliases,
} from '../inference/dev-live-guidance';
import { DevTenantAccessService } from '../persistence/dev-tenant-access.service';
import { DEMO_DISCLAIMER, DEMO_GUIDANCE } from '../inference/demo-guidance';

@Controller()
export class EligibilityController {
  constructor(
    private readonly config: ConfigService,
    private readonly trusted: TrustedContextService,
    private readonly tenantAccess: DevTenantAccessService,
  ) {}
  // Authentication is enforced by the global exact-handler policy, not an optional decorator.
  @Get('eligibility')
  async eligibility(@Req() request: Request) {
    const policy = this.config.get<DevLivePilotPolicy>('AI_DEV_LIVE_PILOT_POLICY');
    if (this.config.get<boolean>('AI_DEV_LIVE_PILOT_ENABLED') === true && policy) {
      const { tenantId, id } = this.trusted.verifyRequest(request);
      const status = policy.tenantBeta
        ? await this.tenantAccess.status(policy, tenantId, id)
        : undefined;
      if (status !== undefined && status !== 'available')
        return { eligible: true, inferenceAvailable: false, livePilotStatus: status };
      if (isDevPilotPrincipal(policy, tenantId, id)) {
        const catalog = listDevLiveGuidance();
        const approved = catalog.filter(({ input }) =>
          matchesDevPilotEnvelope(policy, input.question),
        );
        const questions = approved
          .filter(({ binding }) => !followUpTopic(binding.entryId))
          .map(({ input }) => input.question);
        const topics = guidanceTopics.flatMap(({ id, label }) => {
          const starter = approved.find(({ binding }) => binding.entryId === id);
          if (!starter) return [];
          return [
            {
              id,
              label,
              question: starter.input.question,
              followUps: approved
                .filter(({ binding }) => followUpTopic(binding.entryId) === id)
                .map(({ input }) => input.question),
            },
          ];
        });
        const aliases = listDevLiveQuestionAliases(catalog)
          .filter(({ guidance }) => approved.includes(guidance))
          .map(({ text, guidance }) => ({ text, question: guidance.input.question }));
        if (questions.length)
          return {
            eligible: true,
            inferenceAvailable: true,
            ...(policy.tenantBeta ? { livePilotStatus: 'available' } : {}),
            livePilot: {
              questions,
              normalization: 'ascii-v1' as const,
              ...(aliases.length ? { aliases } : {}),
              ...(topics.some(({ followUps }) => followUps.length) ? { topics } : {}),
            },
          };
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

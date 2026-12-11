import { ConsoleLogger } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';

const contexts = new AsyncLocalStorage<{ started: number; requestId?: string }>();
const logger = new ConsoleLogger('AiDevRequest');

export function withDevRequestTiming(next: () => void): void {
  if (process.env.DEPLOY_ENV === 'dev') contexts.run({ started: performance.now() }, next);
  else next();
}

export function bindDevRequestTiming(requestId: string): void {
  const context = contexts.getStore();
  if (context && /^[a-f0-9-]{36}$/.test(requestId)) context.requestId = requestId;
}

export function recordDevRequestTiming(stage: string, began?: number, status?: number): void {
  const context = contexts.getStore();
  if (!context?.requestId) return;
  try {
    logger.log(
      JSON.stringify({
        requestId: context.requestId,
        stage,
        elapsedMs: Math.round(performance.now() - context.started),
        ...(began === undefined ? {} : { durationMs: Math.round(performance.now() - began) }),
        ...(status === undefined ? {} : { status }),
      }),
    );
  } catch {
    // Diagnostics cannot affect request processing.
  }
}

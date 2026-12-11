import { createHash } from 'node:crypto';
import { readFile, readlink } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

export async function checkDevEgress(): Promise<boolean> {
  const path = process.env.AI_DEV_EGRESS_GATE_PATH;
  if (path === undefined) return true;
  if (
    path !== '/run/workphelo-ai-egress/ready' ||
    process.env.DEPLOY_ENV !== 'dev' ||
    process.env.AI_DEV_LIVE_PILOT_ENABLED !== 'true'
  )
    return false;

  try {
    const namespace = await readlink('/proc/self/ns/net');
    const state = await readFile(path, 'utf8');
    if (state.trim() !== namespace) return false;
    const rawPolicy = process.env.AI_DEV_LIVE_PILOT_POLICY;
    if (!rawPolicy) return false;
    const policy: unknown = JSON.parse(rawPolicy);
    if (
      !policy ||
      typeof policy !== 'object' ||
      !('mode' in policy) ||
      policy.mode !== 'persistent' ||
      !('revision' in policy) ||
      typeof policy.revision !== 'number' ||
      !Number.isSafeInteger(policy.revision)
    )
      return false;
    const digest = createHash('sha256').update(rawPolicy).digest('hex');
    return (
      (await readFile('/run/workphelo-ai-egress/policy', 'utf8')).trim() ===
      `${policy.revision} ${digest}`
    );
  } catch {
    return false;
  }
}

export async function waitForDevEgress(): Promise<void> {
  for (let check = 0; check < 60; check++) {
    if (await checkDevEgress()) return;
    await delay(500);
  }
  throw new Error('DEV egress policy unavailable');
}

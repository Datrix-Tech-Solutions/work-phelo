import { sha256 } from './grant';

const endpoint = 'https://api.openai.com/v1/responses';

/** The relay must synchronously start the write on a prepared channel. */
export interface ProbeTransport {
  readonly project: string;
  readonly emergencyStop: AbortSignal;
  initiate(input: string, request: RequestInit): Promise<Response>;
}

export function createProbeEgress(transport: ProbeTransport, project: string, digest: string) {
  let inFence = false;
  let initiated = false;
  let upstreamResponse = false;
  let requestId: string | undefined;
  const http: typeof fetch = async (input, request) => {
    if (
      !inFence ||
      initiated ||
      transport.emergencyStop.aborted ||
      transport.project !== project ||
      input !== endpoint ||
      request?.method !== 'POST' ||
      request.redirect !== 'error' ||
      !request.signal ||
      request.signal.aborted ||
      typeof request.body !== 'string' ||
      sha256(request.body) !== digest
    )
      throw new Error('Probe egress denied');

    initiated = true;
    const signal = AbortSignal.any([request.signal, transport.emergencyStop]);
    const response = await transport.initiate(input, { ...request, signal });
    upstreamResponse = !response.redirected;
    const candidate = upstreamResponse && response.headers.get('x-request-id');
    if (candidate && /^req_[A-Za-z0-9_-]{1,120}$/.test(candidate)) requestId = candidate;
    return response;
  };
  return {
    http,
    withinFence(start: () => void) {
      if (inFence || initiated || transport.emergencyStop.aborted) return;
      inFence = true;
      try {
        start();
      } finally {
        inFence = false;
      }
    },
    evidence: () => ({ initiated, upstreamResponse, requestId }),
  };
}

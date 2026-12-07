import { OPENAI_RESPONSES_ENDPOINT } from '../openai-responses.adapter';
import { sha256 } from './grant';

const admissions = new Set<symbol>();

export function consumeProbeAdmission(admission: symbol): boolean {
  return admissions.delete(admission);
}

export interface ProbeFrame {
  readonly endpoint: string;
  readonly project: string;
  readonly model: string;
  readonly body: string;
  readonly digest: string;
  readonly authorization: string;
}

/** A transport instance belongs to exactly one runner invocation. */
export interface ProbeTransport {
  readonly project: string;
  readonly emergencyStop: AbortSignal;
  prepare?(frame: Readonly<ProbeFrame>, signal: AbortSignal): Promise<void>;
  /** Synchronously admits the staged write, then returns a promise for the response. */
  initiate(input: string, request: RequestInit, admission: symbol): Promise<Response>;
  close?(): void;
}

export function createProbeEgress(transport: ProbeTransport, project: string, digest: string) {
  const stop = transport.emergencyStop;
  let inFence = false;
  let initiated = false;
  let upstreamResponse = false;
  let requestId: string | undefined;
  const http: typeof fetch = async (input, request) => {
    if (
      !inFence ||
      initiated ||
      stop.aborted ||
      transport.project !== project ||
      input !== OPENAI_RESPONSES_ENDPOINT ||
      request?.method !== 'POST' ||
      request.redirect !== 'error' ||
      !request.signal ||
      request.signal.aborted ||
      typeof request.body !== 'string' ||
      sha256(request.body) !== digest
    )
      throw new Error('Probe egress denied');

    initiated = true;
    const signal = AbortSignal.any([request.signal, stop]);
    const admission = Symbol('single synchronous probe write');
    admissions.add(admission);
    let pending: Promise<Response>;
    try {
      pending = transport.initiate(input, { ...request, signal }, admission);
    } finally {
      admissions.delete(admission);
    }
    const response = await pending;
    upstreamResponse = !response.redirected;
    const candidate = upstreamResponse && response.headers.get('x-request-id');
    if (candidate && /^req_[A-Za-z0-9_-]{1,120}$/.test(candidate)) requestId = candidate;
    return response;
  };
  return {
    http,
    withinFence(start: () => void) {
      if (inFence || initiated || stop.aborted) return;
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

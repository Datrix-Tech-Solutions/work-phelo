import {
  Controller,
  All,
  Req,
  Res,
  Logger,
  HttpException,
  ServiceUnavailableException,
  ForbiddenException,
  GatewayTimeoutException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import * as http from 'http';
import * as https from 'https';
import * as jwt from 'jsonwebtoken';
import { createHash, createHmac, randomUUID } from 'crypto';
import {
  isOwnLeaveBalance,
  isSwaggerEnabled,
  OWN_LEAVE_HR_PATH,
  OWN_LEAVE_OPERATION,
  OWN_LEAVE_PERMISSION,
  OWN_LEAVE_PROOF_SECONDS,
  OWN_LEAVE_PUBLIC_PATH,
  ownLeavePrototypeEnabled,
} from '@work-phelo/config';
import { JwtPayload, RequestUser } from '@work-phelo/types';
import {
  GatewayServiceName,
  gatewayServiceConfig,
  getConfiguredGatewayServices,
  getGatewayServiceUrl,
} from '../config/runtime-env';
import { isAllowedForCareersToken } from './careers-scope';
import {
  AI_INTEGRITY_HEADER,
  selectAiAccessCredential,
} from './ai-request-integrity';
import { forwardAiConversation } from './ai-conversation-proxy';
import { AiRateAdmission } from './ai-rate-admission';
import { Inject, Optional } from '@nestjs/common';

const AUTH_LOOKUP_TIMEOUT_MS = 5_000;

const PUBLIC_PATTERNS = [
  /^\/api\/v1\/auth\/login$/,
  /^\/api\/v1\/auth\/login\/(?:verify|resend)-otp$/,
  /^\/api\/v1\/auth\/admin\/login$/,
  /^\/api\/v1\/auth\/refresh$/,
  /^\/api\/v1\/auth\/verify-email$/,
  /^\/api\/v1\/auth\/resend-verification$/,
  /^\/api\/v1\/auth\/forgot-password$/,
  /^\/api\/v1\/auth\/reset-password$/,
  /^\/api\/v1\/auth\/force-reset-password$/,
  /^\/api\/v1\/auth\/google(?:\/callback)?$/,
  /^\/api\/v1\/auth\/microsoft(?:\/callback)?$/,
  /^\/api\/v1\/auth\/tenants\/register$/,
  /^\/api\/v1\/auth\/recruiters\/(?:register|confirm-email|resend-confirmation|login)$/,
  /^\/api\/v1\/auth\/tenants\/slug\/[^/]+\/branding$/,
  /^\/api\/v1\/auth\/users\/accept-invite$/,
  /^\/api\/v1\/auth\/mfa\/send-sms$/,
  /^\/api\/v1\/hr\/recruitment\/public\/board$/,
  /^\/api\/v1\/hr\/recruitment\/public\/vacancies$/,
  /^\/api\/v1\/hr\/recruitment\/public\/vacancies\/[^/]+$/,
  /^\/api\/v1\/hr\/recruitment\/public\/vacancies\/[^/]+\/applications$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/basic-info$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/professional-info$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/questions$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/review$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/submit$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/documents$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/documents\/upload$/,
  /^\/api\/v1\/hr\/recruitment\/public\/applications\/[^/]+\/documents\/[^/]+$/,
  /^\/api\/v1\/operations\/reinsurance\/health$/,
  /^\/api\/v1\/operations\/inventory\/health$/,
  /^\/api\/v1\/accounting\/health$/,
];

const SWAGGER_PUBLIC_PATTERNS = [
  /^\/api\/v1\/auth\/docs(?:\/.*|-json|-yaml)?$/,
  /^\/api\/v1\/hr\/docs(?:\/.*|-json|-yaml)?$/,
  /^\/api\/v1\/notification\/docs(?:\/.*|-json|-yaml)?$/,
  /^\/api\/v1\/subscription\/docs(?:\/.*|-json|-yaml)?$/,
  /^\/api\/v1\/marketing\/docs(?:\/.*|-json|-yaml)?$/,
  /^\/api\/v1\/operations\/reinsurance\/docs(?:\/.*|-json|-yaml)?$/,
  /^\/api\/v1\/operations\/inventory\/docs(?:\/.*|-json|-yaml)?$/,
  /^\/api\/v1\/accounting\/docs(?:\/.*|-json|-yaml)?$/,
];

const FORWARDED_AUTH_CONTEXT_HEADERS = [
  'x-user-id',
  'x-user-email',
  'x-user-role',
  'x-tenant-id',
  'x-tenant-slug',
  'x-tenant-name',
  'x-user-first-name',
  'x-company-role-id',
  'x-user-permissions',
  'x-gateway-permissions-signature',
  'x-gateway-auth-context',
] as const;

const AI_GUIDANCE_PATH = '/api/v1/ai/guidance';

const DEFAULT_PROXY_TIMEOUT_MS = 30_000;
const MAX_PROXY_TIMEOUT_MS = 300_000;

@Controller()
export class ProxyController {
  constructor(
    @Optional()
    @Inject(AiRateAdmission)
    private readonly admission: AiRateAdmission = new AiRateAdmission(),
  ) {}
  private readonly logger = new Logger(ProxyController.name);
  private readonly services = getConfiguredGatewayServices();

  private resolveDownstream(pathParts: string[]): {
    service: GatewayServiceName | undefined;
    consumedPathParts: number;
  } {
    // Operations is a public navigation namespace, while Reinsurance remains
    // the deployable downstream service boundary.
    if (pathParts[2] === 'operations' && pathParts[3] === 'reinsurance') {
      return { service: 'reinsurance', consumedPathParts: 4 };
    }
    if (pathParts[2] === 'operations' && pathParts[3] === 'inventory') {
      return { service: 'inventory', consumedPathParts: 4 };
    }

    return {
      service: pathParts[2] as GatewayServiceName | undefined,
      consumedPathParts: 3,
    };
  }

  private fetchCurrentState(
    authServiceUrl: string,
    token: string,
    timeoutMs = AUTH_LOOKUP_TIMEOUT_MS,
    deadlineTimeout = false,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer: { deadline?: NodeJS.Timeout } = {};
      // `reason` is only logged, so an outage can be traced; it is never sent to the client.
      const fail = (
        reason?: string,
        error: HttpException = new ServiceUnavailableException(
          'Current authorization state is unavailable',
        ),
      ) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer.deadline);
        if (reason) this.logger.warn(`Auth state lookup failed: ${reason}`);
        reject(error);
      };
      let url: URL;
      try {
        url = new URL(authServiceUrl);
        if (!['http:', 'https:'].includes(url.protocol))
          throw new Error('Invalid Auth URL');
      } catch {
        fail('invalid Auth service URL');
        return;
      }
      const isHttps = url.protocol === 'https:';
      const port = url.port ? parseInt(url.port) : isHttps ? 443 : 80;

      const req = (isHttps ? https : http).request(
        {
          hostname: url.hostname,
          port,
          path: '/me',
          method: 'GET',
          headers: { Cookie: `access_token=${token}` },
        },
        (res) => {
          res.on('error', () => fail('response error'));
          res.on('aborted', () => fail('response aborted'));
          if (res.statusCode !== 200) {
            const status =
              res.statusCode === 401
                ? 401
                : res.statusCode === 403 || res.statusCode === 404
                  ? 403
                  : 503;
            // 401, 403 and 404 are ordinary rejected sessions, not failures.
            fail(
              status === 503 ? `Auth responded ${res.statusCode}` : undefined,
              new HttpException(
                status === 503
                  ? 'Current authorization state is unavailable'
                  : 'Current session is not authorized',
                status,
              ),
            );
            res.resume();
            return;
          }
          let data = '';
          res.on('data', (chunk: Buffer | string) => {
            data += chunk.toString();
            if (Buffer.byteLength(data) > 1_048_576) {
              fail('response too large');
              req.destroy();
            }
          });
          res.on('end', () => {
            if (settled) return;
            try {
              const body: unknown = JSON.parse(data);
              settled = true;
              clearTimeout(timer.deadline);
              resolve(body);
            } catch {
              fail('response was not valid JSON');
            }
          });
        },
      );
      const timeout = () => {
        fail(
          `timed out after ${timeoutMs}ms`,
          deadlineTimeout ? new GatewayTimeoutException() : undefined,
        );
        req.destroy();
      };
      timer.deadline = setTimeout(timeout, timeoutMs);
      req.setTimeout(timeoutMs, timeout);
      req.on('error', (err: NodeJS.ErrnoException) =>
        fail(`request error ${err.code ?? err.message}`),
      );
      req.end();
    });
  }

  private currentUser(body: unknown, payload: JwtPayload): RequestUser {
    const record = (value: unknown): value is Record<string, unknown> =>
      value !== null && typeof value === 'object' && !Array.isArray(value);
    const booleans = (value: unknown) =>
      record(value) &&
      Object.values(value).every((v) => typeof v === 'boolean');
    if (!record(body) || !record(body.user))
      throw new ServiceUnavailableException(
        'Current authorization state is unavailable',
      );
    const user = body.user;
    if (
      ![
        'id',
        'tenantId',
        'email',
        'tenantSlug',
        'tenantName',
        'firstName',
      ].every((key) => typeof user[key] === 'string') ||
      !['SUPER_ADMIN', 'TENANT_ADMIN', 'EMPLOYEE'].includes(
        user.role as string,
      ) ||
      !booleans(user.moduleConfig) ||
      (user.integrationConfig !== undefined &&
        !booleans(user.integrationConfig)) ||
      !record(user.featureConfig) ||
      !Object.values(user.featureConfig).every(booleans) ||
      !Array.isArray(body.permissions) ||
      !body.permissions.every((p) => typeof p === 'string')
    ) {
      throw new ServiceUnavailableException(
        'Current authorization state is unavailable',
      );
    }
    if (user.id !== payload.sub || user.tenantId !== payload.tenantId)
      throw new ForbiddenException('Current session is not authorized');
    return {
      id: user.id,
      tenantId: user.tenantId,
      role: user.role as string,
      email: user.email as string,
      tenantSlug: user.tenantSlug as string,
      tenantName: user.tenantName as string,
      firstName: user.firstName as string,
      moduleConfig: user.moduleConfig as Record<string, boolean>,
      integrationConfig: (user.integrationConfig ?? {}) as Record<
        string,
        boolean
      >,
      featureConfig: user.featureConfig as Record<
        string,
        Record<string, boolean>
      >,
      permissions: body.permissions,
    };
  }

  private isPublicPath(path: string): boolean {
    if (PUBLIC_PATTERNS.some((pattern) => pattern.test(path))) {
      return true;
    }

    return (
      isSwaggerEnabled() &&
      SWAGGER_PUBLIC_PATTERNS.some((pattern) => pattern.test(path))
    );
  }

  private shouldStreamRequestBody(req: Request): boolean {
    if (!['POST', 'PUT', 'PATCH'].includes(req.method)) {
      return false;
    }

    const contentTypeHeader = req.headers['content-type'];
    const contentType = Array.isArray(contentTypeHeader)
      ? contentTypeHeader.join(';')
      : contentTypeHeader;

    return (
      contentType?.toLowerCase().startsWith('multipart/form-data') ?? false
    );
  }

  private async ownLeaveBalance(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store, private');
    const unavailable = (statusCode: number) =>
      res.status(statusCode).json({ status: 'unavailable' });
    if (!ownLeavePrototypeEnabled(process.env)) return unavailable(404);
    if (
      req.method !== 'GET' ||
      req.originalUrl !== OWN_LEAVE_PUBLIC_PATH ||
      req.headers['transfer-encoding'] !== undefined ||
      ![undefined, '0'].includes(req.headers['content-length']) ||
      (req.headers['sec-fetch-site'] !== undefined &&
        req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return unavailable(400);

    let token: string;
    let payload: JwtPayload;
    try {
      token = selectAiAccessCredential(req);
      const verified = jwt.verify(token, process.env.JWT_SECRET!, {
        algorithms: ['HS256'],
      });
      if (
        typeof verified === 'string' ||
        typeof verified.sub !== 'string' ||
        typeof verified.tenantId !== 'string' ||
        verified.scope !== undefined ||
        !Number.isSafeInteger(verified.exp)
      )
        return unavailable(401);
      payload = verified as JwtPayload;
    } catch {
      return unavailable(401);
    }

    const authUrl = getGatewayServiceUrl('auth');
    const hrUrl = getGatewayServiceUrl('hr');
    if (!authUrl || !hrUrl) return unavailable(503);
    const entitled = (user: RequestUser) =>
      user.tenantId === process.env.OWN_LEAVE_PROTOTYPE_TENANT_ID &&
      user.moduleConfig?.hr === true &&
      user.featureConfig?.hr?.leave === true &&
      user.permissions?.includes(OWN_LEAVE_PERMISSION) === true;
    const deadline = Date.now() + 6_000;
    try {
      const user = this.currentUser(
        await this.fetchCurrentState(authUrl, token, 1_500),
        payload,
      );
      if (!entitled(user)) return unavailable(403);
      const { permissions, ...identity } = user;
      const serialized = JSON.stringify(permissions);
      const assertion = jwt.sign(
        {
          user: identity,
          permissionsHash: createHash('sha256')
            .update(serialized)
            .digest('hex'),
          tokenHash: createHash('sha256').update(token).digest('hex'),
          operation: OWN_LEAVE_OPERATION,
          method: 'GET',
          path: OWN_LEAVE_HR_PATH,
        },
        process.env.JWT_SECRET!,
        {
          algorithm: 'HS256',
          issuer: 'workphelo-gateway',
          audience: 'hr',
          expiresIn: OWN_LEAVE_PROOF_SECONDS,
          jwtid: randomUUID(),
        },
      );
      const remaining = deadline - Date.now() - 1_500;
      if (remaining <= 0) return unavailable(503);
      const upstream = await fetch(new URL(OWN_LEAVE_HR_PATH, hrUrl), {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(remaining),
        headers: {
          authorization: `Bearer ${token}`,
          'cache-control': 'no-store',
          'x-user-permissions': serialized,
          'x-gateway-auth-context': assertion,
        },
      });
      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel();
        return unavailable(
          upstream.status === 403 ? 403 : upstream.status === 404 ? 404 : 503,
        );
      }
      const reader = upstream.body.getReader();
      let length = 0;
      const chunks: Uint8Array[] = [];
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 512) {
          await reader.cancel();
          return unavailable(503);
        }
        chunks.push(value);
      }
      const balance: unknown = JSON.parse(
        Buffer.concat(chunks).toString('utf8'),
      );
      if (!isOwnLeaveBalance(balance)) return unavailable(503);
      const recheckBudget = Math.min(deadline - Date.now(), 1_500);
      if (recheckBudget <= 0) return unavailable(503);
      const current = this.currentUser(
        await this.fetchCurrentState(authUrl, token, recheckBudget),
        payload,
      );
      if (!entitled(current)) return unavailable(403);
      if (Date.now() >= deadline || payload.exp! * 1000 <= Date.now())
        return unavailable(503);
      return res.status(200).json(balance);
    } catch (error) {
      const statusCode =
        error instanceof HttpException ? error.getStatus() : 503;
      return unavailable(
        statusCode === 401 || statusCode === 403 ? statusCode : 503,
      );
    }
  }

  @All('api/v1/{*path}')
  async proxy(@Req() req: Request, @Res() res: Response) {
    // Reserve the entire assistance namespace, including request aliases, before generic logging/proxying.
    let decodedPath = req.path;
    try {
      decodedPath = decodeURIComponent(decodedPath);
    } catch {
      /* A malformed path cannot receive the fixed operation proof. */
    }
    if (/^\/api\/+v1\/+hr\/+leave\/+assistance(?:\/|$)/i.test(decodedPath)) {
      return this.ownLeaveBalance(req, res);
    }
    // pathParts: ['api', 'v1', 'auth', 'login', ...]
    const pathParts = req.path.split('/').filter(Boolean);
    const { service, consumedPathParts } = this.resolveDownstream(pathParts);
    const guidance =
      pathParts[2]?.toLowerCase() === 'ai' &&
      pathParts[consumedPathParts]?.toLowerCase() === 'guidance';
    if (guidance) {
      res.setHeader('Cache-Control', 'no-store');
      if (req.method !== 'GET' || req.path !== AI_GUIDANCE_PATH) {
        return res.status(404).json({ message: 'Not found', statusCode: 404 });
      }
      if (
        req.originalUrl !== AI_GUIDANCE_PATH ||
        req.headers['transfer-encoding'] !== undefined ||
        ![undefined, '0'].includes(req.headers['content-length']) ||
        req.headers['idempotency-key'] !== undefined
      ) {
        return res.status(400).json({
          message: 'Invalid guidance request',
          statusCode: 400,
        });
      }
    }
    const serviceUrl = service ? getGatewayServiceUrl(service) : undefined;

    if (
      service === 'ai' &&
      pathParts[consumedPathParts]?.toLowerCase() === 'conversations'
    ) {
      for (const header of FORWARDED_AUTH_CONTEXT_HEADERS)
        delete req.headers[header];
      delete req.headers[AI_INTEGRITY_HEADER];
      return forwardAiConversation(
        req,
        res,
        serviceUrl,
        async (token, deadlineAtMs) => {
          let payload: JwtPayload;
          try {
            const value = jwt.verify(token, process.env.JWT_SECRET!, {
              algorithms: ['HS256'],
            });
            if (
              typeof value === 'string' ||
              typeof value.sub !== 'string' ||
              !value.sub.trim() ||
              typeof value.tenantId !== 'string' ||
              !value.tenantId.trim() ||
              !Number.isInteger(value.iat) ||
              !Number.isInteger(value.exp)
            )
              throw new Error();
            if (
              value.scope !== undefined ||
              value.type !== undefined ||
              value.iss !== undefined ||
              value.aud !== undefined
            )
              throw new ForbiddenException();
            payload = value as JwtPayload;
          } catch (error) {
            if (error instanceof HttpException) throw error;
            throw new HttpException('Unauthorized', 401);
          }
          const authUrl = getGatewayServiceUrl('auth');
          if (!authUrl) throw new ServiceUnavailableException();
          try {
            return this.currentUser(
              await this.fetchCurrentState(
                authUrl,
                token,
                Math.max(
                  1,
                  Math.min(AUTH_LOOKUP_TIMEOUT_MS, deadlineAtMs - Date.now()),
                ),
                true,
              ),
              payload,
            );
          } catch (error) {
            if (Date.now() >= deadlineAtMs) throw new GatewayTimeoutException();
            throw error;
          }
        },
        (user, method) => this.admission.admit(user.tenantId, user.id, method),
      );
    }

    if (!serviceUrl) {
      if (guidance)
        return res.status(503).json({
          message: 'Product guidance is unavailable',
          statusCode: 503,
        });
      const availableServices = Object.keys(this.services);

      return res.status(503).json({
        message: `Service '${service ?? 'unknown'}' is not configured for this environment`,
        availableServices,
        statusCode: 503,
      });
    }

    for (const header of FORWARDED_AUTH_CONTEXT_HEADERS) {
      delete req.headers[header];
    }
    if (service === 'ai') delete req.headers[AI_INTEGRITY_HEADER];

    const isPublic = this.isPublicPath(req.path);

    if (!isPublic) {
      const cookies = req.cookies as Record<string, string> | undefined;
      let token =
        cookies?.access_token ||
        req.headers.authorization?.replace('Bearer ', '');

      if (!token) {
        return res
          .status(401)
          .json({ message: 'No token provided', statusCode: 401 });
      }

      try {
        if (service === 'ai') {
          try {
            token = selectAiAccessCredential(req);
          } catch {
            throw new HttpException(
              'Invalid authentication representation',
              400,
            );
          }
        }
        const payload = jwt.verify(
          token,
          process.env.JWT_SECRET!,
        ) as JwtPayload;

        if (service === 'ai' && payload.scope !== undefined) {
          return res.status(403).json({
            message: 'This session cannot access this resource',
            statusCode: 403,
          });
        }

        // Tokens issued to the careers site may only reach the job-posting routes.
        if (
          payload.scope === 'careers' &&
          !isAllowedForCareersToken(req.method, req.path)
        ) {
          return res.status(403).json({
            message: 'This session cannot access this resource',
            statusCode: 403,
          });
        }

        const authUrl = getGatewayServiceUrl('auth');
        if (!authUrl)
          throw new ServiceUnavailableException(
            'Current authorization state is unavailable',
          );
        let currentState: unknown;
        try {
          currentState = await this.fetchCurrentState(authUrl, token);
        } catch (error) {
          if (error instanceof HttpException) throw error;
          throw new ServiceUnavailableException(
            'Current authorization state is unavailable',
          );
        }
        const user = this.currentUser(currentState, payload);
        if (service === 'ai') {
          req.headers.authorization = `Bearer ${token}`;
          delete req.headers.cookie;
        }
        req.headers['x-user-id'] = user.id;
        req.headers['x-user-email'] = user.email;
        req.headers['x-user-role'] = user.role;
        req.headers['x-tenant-id'] = user.tenantId;
        req.headers['x-tenant-slug'] = user.tenantSlug;
        req.headers['x-tenant-name'] = user.tenantName;
        req.headers['x-user-first-name'] = user.firstName;
        // Preserve the permissions contract for other services; HR also requires the full current context.
        if (service !== 'auth') {
          const { permissions, ...identity } = user;
          const serializedPermissions = JSON.stringify(permissions);
          req.headers['x-user-permissions'] = serializedPermissions;
          req.headers['x-gateway-permissions-signature'] = this.signPermissions(
            payload.sub,
            payload.tenantId,
            serializedPermissions,
          );
          req.headers['x-gateway-auth-context'] = jwt.sign(
            {
              user: identity,
              permissionsHash: createHash('sha256')
                .update(serializedPermissions)
                .digest('hex'),
              tokenHash: createHash('sha256').update(token).digest('hex'),
            },
            process.env.JWT_SECRET!,
            { issuer: 'workphelo-gateway', audience: service, expiresIn: 30 },
          );
        }
      } catch (error) {
        if (error instanceof HttpException) {
          return res
            .status(error.getStatus())
            .json({ message: error.message, statusCode: error.getStatus() });
        }
        return res
          .status(401)
          .json({ message: 'Invalid or expired token', statusCode: 401 });
      }
    }

    // Strip the public route namespace before forwarding downstream:
    // /api/v1/auth/login -> /auth/login (auth-service)
    // /api/v1/hr/departments -> /departments (hr-service)
    // /api/v1/operations/reinsurance/health -> /api/health (reinsurance-service)
    const remainingParts = pathParts.slice(consumedPathParts);
    const downstreamPath = '/' + remainingParts.join('/');

    // Foundation probes are internal operational endpoints, not assistant APIs.
    if (service === 'ai' && ['/health', '/ready'].includes(downstreamPath)) {
      return res.status(404).json({ message: 'Not found', statusCode: 404 });
    }
    // Noncanonical eligibility aliases must not bypass the dedicated conversation path.
    if (
      service === 'ai' &&
      (/^\/conversations(?:\/|$)/.test(downstreamPath) ||
        /[%\\]/.test(req.path) ||
        req.path.includes('//') ||
        req.path.endsWith('/') ||
        req.path.split('/').some((part) => part === '.' || part === '..'))
    ) {
      return res.status(404).json({ message: 'Not found', statusCode: 404 });
    }

    const queryString = req.url.includes('?')
      ? req.url.substring(req.url.indexOf('?'))
      : '';
    const downstreamPrefix =
      service && gatewayServiceConfig[service]?.downstreamPrefix
        ? gatewayServiceConfig[service].downstreamPrefix
        : '';
    const targetPath = downstreamPrefix + downstreamPath + queryString;

    this.logger.log(
      service === 'ai'
        ? `${req.method} /api/v1/ai → ai`
        : `${req.method} ${req.path} → ${serviceUrl}${targetPath}`,
    );

    const url = new URL(serviceUrl);
    const isHttps = url.protocol === 'https:';
    const port = url.port ? parseInt(url.port) : isHttps ? 443 : 80;

    const forwardHeaders: any = {
      ...req.headers,
      host: url.hostname,
      'content-type': req.headers['content-type'] || 'application/json',
    };

    if (
      service === 'accounting' &&
      /^\/api\/v1\/accounting\/docs(?:\/.*|-json|-yaml)?$/.test(req.path)
    ) {
      forwardHeaders['x-workphelo-gateway-docs'] = 'accounting';
      forwardHeaders['x-forwarded-host'] = req.headers.host;
      forwardHeaders['x-forwarded-proto'] = req.protocol;
    }

    if (req.headers.cookie) {
      forwardHeaders.cookie = req.headers.cookie;
    }

    const options: http.RequestOptions = {
      hostname: url.hostname,
      port,
      path: targetPath,
      method: req.method,
      headers: forwardHeaders,
      // Eligibility requests can arrive back-to-back during a tenant switch.
      // An incoming Connection: close must never leave a reusable upstream socket.
      ...(service === 'ai' && downstreamPath === '/eligibility'
        ? { agent: false }
        : {}),
    };

    const proxyTimeoutMs = this.proxyTimeoutMs();
    let timedOut = false;
    let clientAborted = false;

    const cleanupProxyListeners = () => {
      req.off('aborted', handleClientAbort);
      res.off('close', cleanupProxyListeners);
    };

    const handleClientAbort = () => {
      clientAborted = true;
      cleanupProxyListeners();
      proxyReq.destroy();
    };

    const proxyReq = this.createProxyRequest(isHttps, options, (proxyRes) => {
      cleanupProxyListeners();
      if (guidance && proxyRes.statusCode !== 200) {
        proxyRes.resume();
        const status = proxyRes.statusCode ?? 503;
        const publicStatus = [400, 401, 403, 404, 429, 503, 504].includes(
          status,
        )
          ? status
          : 503;
        res.status(publicStatus).json({
          message: 'Product guidance is unavailable',
          statusCode: publicStatus,
        });
        return;
      }
      res.status(proxyRes.statusCode || 200);
      Object.entries(proxyRes.headers).forEach(([key, value]) => {
        const header = key.toLowerCase();
        if (
          header === 'transfer-encoding' ||
          (guidance && header === 'cache-control')
        )
          return;
        if (value !== undefined) {
          res.setHeader(key, value);
        }
      });
      proxyRes.pipe(res, { end: true });
    });

    req.on('aborted', handleClientAbort);
    res.on('close', cleanupProxyListeners);

    proxyReq.setTimeout(proxyTimeoutMs, () => {
      timedOut = true;
      cleanupProxyListeners();
      this.logger.warn(
        service === 'ai'
          ? `AI proxy timeout after ${proxyTimeoutMs}ms`
          : `Proxy timeout → ${serviceUrl}${targetPath} after ${proxyTimeoutMs}ms`,
      );
      proxyReq.destroy();
      if (!res.headersSent && !res.writableEnded) {
        res.status(504).json({
          message: 'Gateway timeout while contacting downstream service',
          statusCode: 504,
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    });

    proxyReq.on('error', (err) => {
      cleanupProxyListeners();
      if (timedOut || clientAborted) {
        return;
      }

      this.logger.error(
        service === 'ai'
          ? 'AI proxy unavailable'
          : `Proxy error → ${serviceUrl}${targetPath}: ${err.message}`,
      );
      if (!res.headersSent && !res.writableEnded) {
        res.status(503).json({
          message: 'Service temporarily unavailable',
          statusCode: 503,
        });
      }
    });

    if (this.shouldStreamRequestBody(req)) {
      req.pipe(proxyReq);
      return;
    }

    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body) {
      const body = JSON.stringify(req.body);
      proxyReq.setHeader('Content-Type', 'application/json');
      proxyReq.setHeader('Content-Length', Buffer.byteLength(body));
      proxyReq.write(body);
    }

    proxyReq.end();
  }

  private signPermissions(
    userId: string,
    tenantId: string,
    serializedPermissions: string,
  ): string {
    return createHmac('sha256', process.env.JWT_SECRET!)
      .update(`${userId}:${tenantId}:${serializedPermissions}`)
      .digest('hex');
  }

  private proxyTimeoutMs(): number {
    const configured = Number(process.env.GATEWAY_PROXY_TIMEOUT_MS);

    if (
      Number.isInteger(configured) &&
      configured > 0 &&
      configured <= MAX_PROXY_TIMEOUT_MS
    ) {
      return configured;
    }

    return DEFAULT_PROXY_TIMEOUT_MS;
  }

  private createProxyRequest(
    isHttps: boolean,
    options: http.RequestOptions,
    callback: (response: http.IncomingMessage) => void,
  ): http.ClientRequest {
    return (isHttps ? https : http).request(options, callback);
  }
}

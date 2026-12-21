# syntax=docker/dockerfile:1
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS base
WORKDIR /app
RUN apk add --no-cache openssl

FROM base AS builder
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/ai-service/package.json ./apps/ai-service/package.json
RUN npm ci --workspace=apps/ai-service --include-workspace-root=false --ignore-scripts --no-audit --no-fund
COPY apps/ai-service/nest-cli.json apps/ai-service/tsconfig.json apps/ai-service/tsconfig.build.json ./apps/ai-service/
COPY apps/ai-service/src ./apps/ai-service/src
COPY apps/ai-service/prisma/schema.prisma ./apps/ai-service/prisma/schema.prisma
RUN npm run build --workspace=apps/ai-service
RUN find apps/ai-service/dist -type f ! -name '*.js' -delete

FROM base AS production-dependencies
COPY package.json package-lock.json ./
COPY apps/ai-service/package.json ./apps/ai-service/package.json
RUN npm ci --workspace=apps/ai-service --include-workspace-root=false --omit=dev --ignore-scripts --no-audit --no-fund
# Prisma 5.22 can retain its optional CLI peer despite omitting dev dependencies.
RUN rm -rf node_modules/prisma node_modules/.bin/prisma apps/ai-service/node_modules/prisma apps/ai-service/node_modules/.bin/prisma

FROM base AS runtime
ENV NODE_ENV=production
ENV AI_SERVICE_PORT=4011
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=production-dependencies --chown=node:node /app/apps/ai-service ./apps/ai-service
COPY --from=builder --chown=node:node /app/apps/ai-service/dist ./apps/ai-service/dist
COPY --from=builder --chown=node:node /app/apps/ai-service/prisma/generated/client ./apps/ai-service/prisma/generated/client
WORKDIR /app/apps/ai-service
USER node
EXPOSE 4011
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:' + (process.env.AI_SERVICE_PORT || 4011) + '/api/health', { signal: AbortSignal.timeout(2000) }).then(r => { if (!r.ok) process.exit(1); }).catch(() => process.exit(1))"
CMD ["node", "dist/main.js"]

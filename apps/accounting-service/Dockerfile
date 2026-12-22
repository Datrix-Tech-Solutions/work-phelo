# syntax=docker/dockerfile:1
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS builder
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/types ./packages/types
COPY packages/config ./packages/config
COPY packages/internal-auth ./packages/internal-auth
COPY packages/report-engine ./packages/report-engine
COPY apps/accounting-service ./apps/accounting-service
RUN npm ci
RUN npm run build --workspace=packages/types
RUN npm run build --workspace=packages/config
RUN npm run build --workspace=packages/internal-auth
RUN npm run build --workspace=packages/report-engine
RUN npm run build --workspace=apps/accounting-service

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
RUN apk add --no-cache ca-certificates openssl
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./
COPY --from=builder /app/packages/types/package.json ./packages/types/
COPY --from=builder /app/packages/config/package.json ./packages/config/
COPY --from=builder /app/packages/internal-auth/package.json ./packages/internal-auth/
COPY --from=builder /app/packages/report-engine/package.json ./packages/report-engine/
COPY --from=builder /app/apps/accounting-service/package.json ./apps/accounting-service/
COPY --from=builder /app/packages/types/dist ./packages/types/dist
COPY --from=builder /app/packages/config/dist ./packages/config/dist
COPY --from=builder /app/packages/internal-auth/dist ./packages/internal-auth/dist
COPY --from=builder /app/packages/report-engine/dist ./packages/report-engine/dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/accounting-service/prisma ./apps/accounting-service/prisma
COPY --from=builder /app/apps/accounting-service/dist ./apps/accounting-service/dist
WORKDIR /app/apps/accounting-service
EXPOSE 4008
CMD ["node", "dist/main"]

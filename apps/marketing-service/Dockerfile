# syntax=docker/dockerfile:1
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS builder
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/types/package.json ./packages/types/
COPY packages/schemas/package.json ./packages/schemas/
COPY packages/utils/package.json ./packages/utils/
COPY packages/config/package.json ./packages/config/
COPY packages/internal-auth/package.json ./packages/internal-auth/
COPY packages/report-engine/package.json ./packages/report-engine/
COPY apps/marketing-service/package.json ./apps/marketing-service/
RUN npm ci
RUN npm install --workspace=apps/marketing-service @nestjs/platform-express --ignore-scripts
COPY packages/types ./packages/types
COPY packages/schemas ./packages/schemas
COPY packages/utils ./packages/utils
COPY packages/config ./packages/config
COPY packages/internal-auth ./packages/internal-auth
COPY packages/report-engine ./packages/report-engine
COPY apps/marketing-service ./apps/marketing-service
RUN npm run build --workspace=packages/types
RUN npm run build --workspace=packages/schemas
RUN npm run build --workspace=packages/utils
RUN npm run build --workspace=packages/config
RUN npm run build --workspace=packages/internal-auth
RUN npm run build --workspace=packages/report-engine
RUN npm run build --workspace=apps/marketing-service

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./
COPY --from=builder /app/packages/types/package.json ./packages/types/
COPY --from=builder /app/packages/schemas/package.json ./packages/schemas/
COPY --from=builder /app/packages/utils/package.json ./packages/utils/
COPY --from=builder /app/packages/config/package.json ./packages/config/
COPY --from=builder /app/packages/internal-auth/package.json ./packages/internal-auth/
COPY --from=builder /app/packages/report-engine/package.json ./packages/report-engine/
COPY --from=builder /app/apps/marketing-service/package.json ./apps/marketing-service/
COPY --from=builder /app/packages/types/dist ./packages/types/dist
COPY --from=builder /app/packages/schemas/dist ./packages/schemas/dist
COPY --from=builder /app/packages/utils/dist ./packages/utils/dist
COPY --from=builder /app/packages/config/dist ./packages/config/dist
COPY --from=builder /app/packages/internal-auth/dist ./packages/internal-auth/dist
COPY --from=builder /app/packages/report-engine/dist ./packages/report-engine/dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/marketing-service/node_modules ./apps/marketing-service/node_modules
COPY --from=builder /app/apps/marketing-service/dist ./apps/marketing-service/dist
COPY --from=builder /app/apps/marketing-service/prisma ./apps/marketing-service/prisma
WORKDIR /app/apps/marketing-service
# Fail the image build if Nest's optional RabbitMQ runtime peers are absent.
RUN node -e "const load = require('node:module').createRequire(require.resolve('@nestjs/microservices/package.json')); load('amqplib'); load('amqp-connection-manager')"
EXPOSE 4006
CMD ["node", "dist/main"]


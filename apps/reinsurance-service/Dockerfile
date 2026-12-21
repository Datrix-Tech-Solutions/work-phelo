# syntax=docker/dockerfile:1
FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS builder
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/types ./packages/types
COPY packages/config ./packages/config
COPY apps/reinsurance-service ./apps/reinsurance-service
RUN npm ci
RUN npm run build --workspace=packages/types
RUN npm run build --workspace=packages/config
RUN npm run build --workspace=apps/reinsurance-service

FROM node:24.24.0-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runner
RUN apk add --no-cache \
    ca-certificates \
    chromium \
    freetype \
    harfbuzz \
    nss \
    openssl \
    ttf-freefont
WORKDIR /app
ENV NODE_ENV=production
ENV PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium-browser
COPY --from=builder /app/package.json ./
COPY --from=builder /app/package-lock.json ./
COPY --from=builder /app/packages/types/package.json ./packages/types/
COPY --from=builder /app/packages/config/package.json ./packages/config/
COPY --from=builder /app/apps/reinsurance-service/package.json ./apps/reinsurance-service/
COPY --from=builder /app/packages/types/dist ./packages/types/dist
COPY --from=builder /app/packages/config/dist ./packages/config/dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/reinsurance-service/node_modules ./apps/reinsurance-service/node_modules
COPY --from=builder /app/apps/reinsurance-service/prisma ./apps/reinsurance-service/prisma
COPY --from=builder /app/apps/reinsurance-service/dist ./apps/reinsurance-service/dist
WORKDIR /app/apps/reinsurance-service
# Fail the image build if Nest's optional RabbitMQ runtime peers are absent.
RUN node -e "const load = require('node:module').createRequire(require.resolve('@nestjs/microservices/package.json')); load('amqplib'); load('amqp-connection-manager')"
EXPOSE 4007
CMD ["node", "dist/main"]

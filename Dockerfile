FROM node:22-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g pnpm@12.18.0

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/foliate-engine/package.json ./packages/foliate-engine/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/

RUN pnpm install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY packages/foliate-engine ./packages/foliate-engine
COPY apps/server ./apps/server
COPY apps/web ./apps/web

RUN pnpm --filter @learning-center/shared build \
  && pnpm --filter @learning-center/foliate-engine build \
  && pnpm --filter @learning-center/server db:generate \
  && pnpm --filter @learning-center/server build \
  && pnpm --filter @learning-center/web build

FROM node:22-slim AS runner

ARG GIT_SHA=""
ARG BUILD_TIME=""

ENV NODE_ENV=production
ENV HOME=/tmp
ENV PORT=4174
ENV DATA_DIR=/data
ENV DATABASE_URL=file:/data/learning-center-v2.db
ENV WEB_DIST_DIR=/app/web-dist
ENV GIT_SHA=$GIT_SHA
ENV BUILD_TIME=$BUILD_TIME

RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /app/package.json /app/pnpm-lock.yaml /app/pnpm-workspace.yaml ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/apps/server ./apps/server
COPY --from=builder /app/apps/web/dist ./web-dist

RUN mkdir -p /data

WORKDIR /app/apps/server

EXPOSE 4174
VOLUME ["/data"]

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=5 \
  CMD curl -fsS http://127.0.0.1:4174/api/health || exit 1

CMD ["sh", "-c", "./node_modules/.bin/prisma db push && exec node dist/src/index.js"]

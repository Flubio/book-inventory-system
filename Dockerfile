# syntax=docker/dockerfile:1
# Both build stages run on the builder's own CPU: their output (static files and plain JavaScript,
# no native modules) is the same for every architecture. The final stage has no RUN step, so an
# arm64 image can be built on an amd64 machine without emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine AS base
RUN npm install -g pnpm@11.29.1
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/client/package.json packages/client/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/

FROM base AS web
RUN pnpm install --frozen-lockfile --filter "@books/web..."
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
RUN pnpm --filter @books/web build

FROM base AS deps
RUN pnpm install --frozen-lockfile --prod --filter "@books/server..."
# An empty directory to copy as /data, so that it can be owned by the unprivileged user.
RUN mkdir /empty

FROM node:24-alpine
ENV NODE_ENV=production DB_PATH=/data/library.db WEB_DIR=/app/web NODE_OPTIONS=--disable-warning=ExperimentalWarning
WORKDIR /app
COPY --from=deps /app ./
COPY packages/shared/src packages/shared/src
COPY apps/server/src apps/server/src
COPY --from=web /app/apps/web/dist web
COPY --from=deps --chown=node:node /empty /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/server/src/main.ts"]

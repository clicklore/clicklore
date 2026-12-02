# Clicklore dashboard (Next.js standalone server). Build from the repository root:
#   docker build -f docker/web.Dockerfile -t clicklore-web .
# Nothing is baked in at build time: CLICKLORE_API_URL (and optional CLICKLORE_PUBLIC_URL) are
# read when the container runs, and PORT picks the listening port (default 7002).

ARG NODE_IMAGE=node:24.22-alpine

FROM ${NODE_IMAGE} AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1 NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY apps/site/package.json apps/site/
COPY apps/playground/package.json apps/playground/
COPY packages/protocol/package.json packages/protocol/
COPY packages/browser/package.json packages/browser/
COPY packages/react/package.json packages/react/
COPY packages/vue/package.json packages/vue/
COPY packages/angular/package.json packages/angular/
COPY packages/annotate/package.json packages/annotate/
COPY e2e/package.json e2e/
RUN pnpm install --frozen-lockfile --filter "@clicklore/web..."
COPY packages/protocol packages/protocol
COPY apps/web apps/web
RUN pnpm --filter @clicklore/web build

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=7002
WORKDIR /app
# `output: 'standalone'` traces from the monorepo root, so the server sits at apps/web/server.js.
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
# Code stays root-owned; only Next's cache directory is writable by the `node` user.
RUN mkdir -p apps/web/.next/cache && chown node:node apps/web/.next/cache
USER node
EXPOSE 7002
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
    CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1
CMD ["node", "apps/web/server.js"]

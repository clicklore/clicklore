# Clicklore server (ingest, dashboard API, SDK bundle). Build from the repository root:
#   docker build -f docker/server.Dockerfile -t clicklore-server .
# Runs Postgres and ClickHouse migrations on start, as `pnpm dev` does.

ARG NODE_IMAGE=node:24.22-alpine

FROM ${NODE_IMAGE} AS manifests
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN corepack enable
WORKDIR /repo
# Workspace manifests first, so dependency layers survive source changes. Only named paths are
# copied (never the whole context), on top of .dockerignore.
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

FROM manifests AS build
RUN pnpm install --frozen-lockfile --filter "@clicklore/server..."
COPY packages/protocol packages/protocol
COPY packages/browser packages/browser
COPY apps/server apps/server
# The SDK bundle served at /sdk/clicklore.js (also enforces its size budget), then the server.
RUN pnpm --filter @clicklore/browser build && pnpm --filter @clicklore/server build

# Production dependencies of the server only (workspace packages are bundled into dist). The
# runtime keeps pnpm's layout: apps/server/node_modules links into node_modules/.pnpm.
FROM manifests AS prod-deps
RUN pnpm install --frozen-lockfile --prod --filter @clicklore/server

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=7001 \
    SDK_BUNDLE_PATH=/app/sdk/clicklore.js
WORKDIR /app/apps/server
# Owned by root and read-only for the `node` user the server runs as. The seed (demo account with
# a public password) is not part of the build, so it is not in the image.
COPY --from=prod-deps /repo/node_modules /app/node_modules
COPY --from=prod-deps /repo/apps/server/node_modules ./node_modules
COPY --from=build /repo/apps/server/package.json ./package.json
COPY --from=build /repo/apps/server/dist ./dist
COPY --from=build /repo/packages/browser/dist/clicklore.js /app/sdk/clicklore.js
USER node
EXPOSE 7001
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=3 \
    CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/healthz" || exit 1
CMD ["node", "--enable-source-maps", "dist/main.js"]

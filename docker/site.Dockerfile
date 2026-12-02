# clicklore.com marketing site: `next build` with output: 'export' writes static files to
# apps/site/out/, which Caddy serves on :80. Build from the repository root:
#   docker build -f docker/site.Dockerfile -t clicklore-site .
#
# Optional dogfooding (inlined into the HTML at build time, so these are build args, not runtime
# env): NEXT_PUBLIC_CLICKLORE_KEY adds the Clicklore script tag; leave it empty for no script.
#   docker build -f docker/site.Dockerfile --build-arg NEXT_PUBLIC_CLICKLORE_KEY=cl_... .
#
# Coolify (clicklore.com):
#   - New resource > Public/Private repository > Build pack: Dockerfile.
#   - Base directory: /   Dockerfile location: /docker/site.Dockerfile
#   - Ports exposes: 80   Domains: https://clicklore.com (and https://www.clicklore.com if wanted;
#     Coolify's proxy terminates TLS, the container only speaks plain HTTP).
#   - Build variables: NEXT_PUBLIC_CLICKLORE_KEY (and NEXT_PUBLIC_CLICKLORE_HOST if the SDK is not
#     served from https://app.clicklore.com). Mark them "Build Variable"; changing them needs a
#     rebuild, not a restart.
#   - Health check: Coolify can use the image HEALTHCHECK, or path /healthz on port 80.

ARG NODE_IMAGE=node:24.22-alpine
ARG CADDY_IMAGE=caddy:2.11.9-alpine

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
RUN pnpm install --frozen-lockfile --filter "@clicklore/site..."
COPY apps/site apps/site
ARG NEXT_PUBLIC_CLICKLORE_KEY=
ARG NEXT_PUBLIC_CLICKLORE_HOST=https://app.clicklore.com
RUN rm -rf apps/site/out && pnpm --filter @clicklore/site build

FROM ${CADDY_IMAGE} AS runtime
# Static files only: no admin API, no automatic HTTPS (the proxy in front terminates TLS).
RUN printf '%s\n' \
    '{' \
    '	admin off' \
    '	auto_https off' \
    '	persist_config off' \
    '}' \
    '' \
    ':80 {' \
    '	encode zstd gzip' \
    '' \
    '	header {' \
    '		-Server' \
    '		X-Content-Type-Options nosniff' \
    '		Referrer-Policy strict-origin-when-cross-origin' \
    '	}' \
    '' \
    '	handle /healthz {' \
    '		header Cache-Control no-store' \
    '		respond "ok" 200' \
    '	}' \
    '' \
    '	handle {' \
    '		root * /srv' \
    '		# Agent-facing docs (install.md, llms.txt) and the RSC payloads (*.txt).' \
    '		@md path *.md' \
    '		header @md Content-Type "text/markdown; charset=utf-8"' \
    '		@txt path *.txt' \
    '		header @txt Content-Type "text/plain; charset=utf-8"' \
    '		# Content-hashed build assets never change.' \
    '		@immutable path /_next/static/*' \
    '		header @immutable Cache-Control "public, max-age=31536000, immutable"' \
    '		try_files {path} {path}.html {path}/index.html' \
    '		file_server' \
    '	}' \
    '' \
    '	handle_errors 404 {' \
    '		root * /srv' \
    '		rewrite * /404.html' \
    '		file_server' \
    '	}' \
    '}' \
    > /etc/caddy/Caddyfile \
 && caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
COPY --from=build /repo/apps/site/out /srv
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1

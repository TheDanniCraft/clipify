# syntax=docker/dockerfile:1.29

# -------------------------
# deps (install node_modules)
# -------------------------
FROM oven/bun:1 AS deps
WORKDIR /app

COPY package.json bun.lock ./
COPY patches ./patches
RUN --mount=type=cache,target=/root/.bun \
    --mount=type=secret,id=HEROUI_AUTH_TOKEN,env=HEROUI_AUTH_TOKEN,required=true \
    bun install --frozen-lockfile

# -------------------------
# builder (build Next standalone)
# -------------------------
FROM oven/bun:1 AS builder
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
ARG COOLIFY_URL
ARG SOURCE_COMMIT
ARG SENTRY_RELEASE
ARG SENTRY_RELEASE_PREFIX=clipify
ARG RUNNER_EXECUTION_PUBLIC_KEYS

COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN case "$COOLIFY_URL" in \
    *beta-*.clipify.cloud.thedannicraft.de*) export RUNNER_EXECUTION_PUBLIC_KEYS="$(node -e 'console.log(JSON.stringify(require("./packages/runner/preview-execution-public-keys.json")))')" ;; \
    esac; \
    node scripts/fingerprint-runner.mjs --write-context src/app/lib/runnerContext.generated.ts

RUN --mount=type=secret,id=SENTRY_DSN,env=SENTRY_DSN,required=true \
    --mount=type=secret,id=SENTRY_AUTH_TOKEN,env=SENTRY_AUTH_TOKEN,required=true \
    deployment_build_id="${SOURCE_COMMIT:-$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')}" && \
    SOURCE_COMMIT="${deployment_build_id}" \
    SENTRY_RELEASE="${SENTRY_RELEASE:-${SENTRY_RELEASE_PREFIX}@${deployment_build_id}}" \
    bun run app:build

# -------------------------
# runner (production)
# -------------------------
FROM node:26.15.0-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV INFISICAL_API_URL=https://infisical.thedannicraft.de
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

# Buildx provides this automatically
ARG TARGETARCH
# Pin Infisical for reproducible builds
ARG INFISICAL_VERSION=0.43.46
ARG INFISICAL_SHA_AMD64=3457a1f9fa51f1b04bb759bd60fd5ee77dc51509ac4058248cb8c68b1b1372ff
ARG INFISICAL_SHA_ARM64=89bd57b8ed9934c421565397bb8fdaf4906b61bae2b6d8b68eca2af01393b605

# Minimal OS deps + user creation
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    ffmpeg \
    fonts-dejavu-core \
    fonts-droid-fallback \
    fonts-noto-color-emoji \
    adduser && \
    ffmpeg -version >/dev/null && \
    ffprobe -version >/dev/null && \
    rm -rf /var/lib/apt/lists/* && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# Install Infisical CLI
RUN set -eux; \
    case "${TARGETARCH}" in \
    amd64) \
    INF_ARCH="amd64"; \
    INF_SHA="${INFISICAL_SHA_AMD64}"; \
    ;; \
    arm64) \
    INF_ARCH="arm64"; \
    INF_SHA="${INFISICAL_SHA_ARM64}"; \
    ;; \
    *) echo "Unsupported arch: ${TARGETARCH}" && exit 1 ;; \
    esac; \
    \
    file="cli_${INFISICAL_VERSION}_linux_${INF_ARCH}.tar.gz"; \
    url="https://github.com/Infisical/cli/releases/download/v${INFISICAL_VERSION}/${file}"; \
    tmp="/tmp/${file}"; \
    \
    curl -fsSL "$url" -o "$tmp"; \
    \
    echo "${INF_SHA}  ${tmp}" | sha256sum -c -; \
    \
    tar -xzf "$tmp" -C /usr/local/bin; \
    rm -f "$tmp"; \
    chmod +x /usr/local/bin/infisical; \
    infisical --version

# App runtime files
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle
COPY --from=builder --chown=nextjs:nodejs /app/scripts/run-migrations.mjs ./scripts/run-migrations.mjs
COPY --from=builder --chown=nextjs:nodejs /app/scripts/start-server.mjs ./scripts/start-server.mjs
# Payload Bay Crane receives webhooks through an outbound tunnel. scripts/start-server.mjs starts it only when PAYLOADBAY_CRANE_TOKEN is set, so the image runs unchanged without one.
COPY --from=ghcr.io/payloadbay/crane-bin:0.1.0@sha256:14c85a0f7be15d29bc26a6cc902bb14a248d5fec3c7a709a39a4b801f0282894 /crane /usr/local/bin/crane

RUN mkdir -p /app/logs && chown nextjs:nodejs /app/logs
USER nextjs
EXPOSE 3000

CMD ["infisical", "run", "--projectId", "4bea168c-8d4c-4086-b755-f04fdc5305a1", "--command", "node scripts/run-migrations.mjs && node scripts/start-server.mjs"]

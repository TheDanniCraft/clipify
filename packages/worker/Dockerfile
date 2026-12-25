# syntax=docker/dockerfile:1.29
# Built from the repository root: docker build -f packages/worker/Dockerfile .
FROM --platform=$BUILDPLATFORM oven/bun:1 AS builder
WORKDIR /app
COPY packages/worker/package.json packages/worker/bun.lock ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY packages/worker ./packages/worker
COPY src ./src
RUN bun run build

# Alpine keeps the image small and brings a newer ffmpeg than Debian, which rendered twice as fast on ARM.
FROM alpine:3.25
RUN apk add --no-cache ffmpeg nodejs && \
    ffmpeg -version >/dev/null && \
    node --version
WORKDIR /app
COPY --from=builder /app/packages/worker/dist/worker.mjs ./worker.mjs
ENV NODE_ENV=production
USER nobody
CMD ["node", "worker.mjs"]

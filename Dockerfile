# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@10.6.5 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web/package.json ./apps/web/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/core/package.json ./packages/core/package.json
COPY packages/ai/package.json ./packages/ai/package.json
COPY packages/parsers/package.json ./packages/parsers/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS builder
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter @evalia/web build

FROM node:22-alpine AS runner
ARG EVALIA_VERSION=0.4.0
LABEL org.opencontainers.image.title="Evalia" \
      org.opencontainers.image.description="Open-source AI-native platform for learning, spaced practice, CAT diagnostics, and exams." \
      org.opencontainers.image.source="https://github.com/hacksynth/evalia" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="${EVALIA_VERSION}"

WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV EVALIA_AUTO_MIGRATE="true"
ENV EVALIA_MIGRATIONS_DIR="/app/packages/db/drizzle"

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs && \
    mkdir -p /data/uploads && \
    chown -R nextjs:nodejs /data/uploads

# Next.js standalone server + static assets + PWA public assets + Drizzle SQL migrations
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public
COPY --from=builder --chown=nextjs:nodejs /app/packages/db/drizzle ./packages/db/drizzle

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "apps/web/server.js"]

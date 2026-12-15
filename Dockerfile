# syntax=docker/dockerfile:1.7
# ==============================================================================
# CamPass v5.1 — Multi-Stage Production Dockerfile (Oracle Cloud ARM64 & AMD64)
# Target: Oracle Ampere A1 (VM.Standard.A1.Flex, linux/arm64, 2 OCPU / 12 GB RAM)
# Next.js 16.5.1 Standalone + cacheComponents: true + 128 MB in-memory cache
# ==============================================================================

FROM node:22-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1
ENV TZ=Asia/Ho_Chi_Minh
RUN apk add --no-cache libc6-compat tzdata
WORKDIR /app

# ------------------------------------------------------------------------------
# Stage 1: Install dependencies with frozen pnpm lockfile
# ------------------------------------------------------------------------------
FROM base AS deps
RUN corepack enable && corepack prepare pnpm@10 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# ------------------------------------------------------------------------------
# Stage 2: Build Next.js 16.5.1 standalone bundle
# ------------------------------------------------------------------------------
FROM base AS builder
RUN corepack enable && corepack prepare pnpm@10 --activate
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Public build-time constants inlined into client bundles (never pass secrets here)
ARG NEXT_PUBLIC_APP_URL=https://campass.doantunanghy.dpdns.org
ARG NEXT_PUBLIC_SUPPORT_EMAIL=support@doantunanghy.dpdns.org
ARG NEXT_PUBLIC_OCI_MEDIA_CDN_URL=https://media.doantunanghy.dpdns.org
ARG NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT=https://ik.imagekit.io/campassdemo
ARG NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY=public_campass_demo_key
ARG NEXT_PUBLIC_SUPABASE_URL=
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY=
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY=
ARG NEXT_PUBLIC_SENTRY_DSN=

ENV BUILD_STANDALONE=1
ENV NODE_ENV=production
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
ENV NEXT_PUBLIC_SUPPORT_EMAIL=${NEXT_PUBLIC_SUPPORT_EMAIL}
ENV NEXT_PUBLIC_OCI_MEDIA_CDN_URL=${NEXT_PUBLIC_OCI_MEDIA_CDN_URL}
ENV NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT=${NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT}
ENV NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY=${NEXT_PUBLIC_IMAGEKIT_PUBLIC_KEY}
ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=${NEXT_PUBLIC_SUPABASE_ANON_KEY}
ENV NEXT_PUBLIC_TURNSTILE_SITE_KEY=${NEXT_PUBLIC_TURNSTILE_SITE_KEY}
ENV NEXT_PUBLIC_SENTRY_DSN=${NEXT_PUBLIC_SENTRY_DSN}

RUN pnpm build \
  && rm -f .next/standalone/.env .next/standalone/.env.production .next/standalone/.env.local

# ------------------------------------------------------------------------------
# Stage 3: Minimal non-root runtime image (~160 MB)
# ------------------------------------------------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV TZ=Asia/Ho_Chi_Minh
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN apk add --no-cache curl tzdata \
  && addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# Copy Next.js standalone server + traced minimal node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Copy Vietnamese Satori OG fonts, SQL migrations, and standalone migration runner
COPY --from=builder --chown=nextjs:nodejs /app/src/assets/fonts ./src/assets/fonts
COPY --from=builder --chown=nextjs:nodejs /app/src/db/migrations ./src/db/migrations
COPY --from=builder --chown=nextjs:nodejs /app/deploy/oracle/run-migrations.mjs ./deploy/oracle/run-migrations.mjs

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "server.js"]

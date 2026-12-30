# Multi-stage build for the API
# Stage 1: production dependencies + Prisma Client generation
FROM node:24-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && ./node_modules/.bin/prisma generate

# Stage 2: runtime
FROM node:24-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8000

# Run as an unprivileged user
RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001 -G nodejs

# Copy production node_modules (includes prisma CLI + generated @prisma/client)
COPY --from=deps --chown=nodejs:nodejs /app/node_modules ./node_modules
COPY --chown=nodejs:nodejs . .

# Startup script: validate required env, apply Prisma migrations, then exec Node server
# Until cutover: while DATABASE_URL is a pooled Neon host (-pooler), migrations
# use DIRECT_URL. Otherwise DIRECT_URL is ignored, so a leftover value is harmless.
RUN printf '#!/bin/sh\nset -e\nif [ -z "$DATABASE_URL" ]; then echo "ERROR: DATABASE_URL is not set" >&2; exit 1; fi\nif [ -z "$JWT_ACCESS_SECRET" ] && [ -z "$JWT_SECRET" ]; then echo "ERROR: JWT_ACCESS_SECRET (or JWT_SECRET) is not set" >&2; exit 1; fi\nMIGRATE_URL="$DATABASE_URL"\ncase "$DATABASE_URL" in *-pooler.*) MIGRATE_URL="${DIRECT_URL:-$DATABASE_URL}" ;; esac\nDATABASE_URL="$MIGRATE_URL" ./node_modules/.bin/prisma migrate deploy\nexec node --import ./instrumentation.js server.js\n' > /startup.sh && \
    chmod +x /startup.sh

USER nodejs

EXPOSE 8000

# 127.0.0.1, not localhost: Alpine resolves localhost to ::1 first.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["/startup.sh"]

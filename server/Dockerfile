# Multi-stage build for backend
# Stage 1: Production dependencies + Prisma Client generation
FROM node:20-alpine AS deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --omit=dev && ./node_modules/.bin/prisma generate

# Stage 2: Runtime
FROM node:20-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production

# Create non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# Copy production node_modules (includes prisma CLI + generated @prisma/client)
COPY --from=deps --chown=nodejs:nodejs /app/node_modules ./node_modules
COPY --chown=nodejs:nodejs . .

# Startup script: validate required env, apply Prisma migrations, then exec Node server
RUN printf '#!/bin/sh\nset -e\nif [ -z "$DATABASE_URL" ]; then echo "ERROR: DATABASE_URL is not set" >&2; exit 1; fi\nif [ -z "$JWT_ACCESS_SECRET" ] && [ -z "$JWT_SECRET" ]; then echo "ERROR: JWT_ACCESS_SECRET (or JWT_SECRET) is not set" >&2; exit 1; fi\n./node_modules/.bin/prisma migrate deploy\nexec node server.js\n' > /startup.sh && \
    chmod +x /startup.sh

# Switch to non-root user
USER nodejs

# Expose backend port
EXPOSE 8000

# Health check: polls server readiness
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const port = process.env.PORT || 8000; require('http').get('http://localhost:' + port + '/api/health', (r) => {if (r.statusCode !== 200) throw new Error(r.statusCode)})" || exit 1

CMD ["/startup.sh"]

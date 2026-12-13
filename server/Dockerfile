# Multi-stage build for the API
# Stage 1: production dependencies only
FROM node:20-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Stage 2: runtime
FROM node:20-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=8000

# Run as an unprivileged user
RUN addgroup -g 1001 -S nodejs && adduser -S nodejs -u 1001 -G nodejs

COPY --from=deps --chown=nodejs:nodejs /app/node_modules ./node_modules
COPY --chown=nodejs:nodejs . .

USER nodejs

EXPOSE 8000

# Required secrets are validated by the app itself on boot (config/loadEnv.js);
# a missing one exits with a clear message instead of a half-working container.
# /api/health returns 503 while MongoDB is unreachable.
# 127.0.0.1, not localhost: Alpine resolves localhost to ::1 first.
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Run node directly (no shell wrapper) so it is PID 1 and receives SIGTERM from
# `docker stop` for a graceful shutdown.
CMD ["node", "server.js"]

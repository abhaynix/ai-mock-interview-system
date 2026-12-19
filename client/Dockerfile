# Multi-stage build for the frontend
# Stage 1: build the Vite bundle
FROM --platform=$BUILDPLATFORM node:22-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

# Vite inlines VITE_* values into the bundle at BUILD time, so they are build
# args here (docker-compose passes them), not runtime environment variables.
ARG VITE_SERVER_URL
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_STORAGE_BUCKET
ARG VITE_FIREBASE_MESSAGING_SENDER_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_BRAND_NAME
ARG VITE_SUPPORT_EMAIL
ARG VITE_SITE_URL
ARG VITE_RAZORPAY_KEY_ID
ENV VITE_SERVER_URL=$VITE_SERVER_URL \
    VITE_FIREBASE_API_KEY=$VITE_FIREBASE_API_KEY \
    VITE_FIREBASE_AUTH_DOMAIN=$VITE_FIREBASE_AUTH_DOMAIN \
    VITE_FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID \
    VITE_FIREBASE_STORAGE_BUCKET=$VITE_FIREBASE_STORAGE_BUCKET \
    VITE_FIREBASE_MESSAGING_SENDER_ID=$VITE_FIREBASE_MESSAGING_SENDER_ID \
    VITE_FIREBASE_APP_ID=$VITE_FIREBASE_APP_ID \
    VITE_BRAND_NAME=$VITE_BRAND_NAME \
    VITE_SUPPORT_EMAIL=$VITE_SUPPORT_EMAIL \
    VITE_SITE_URL=$VITE_SITE_URL \
    VITE_RAZORPAY_KEY_ID=$VITE_RAZORPAY_KEY_ID

# Fail the image build (not the user's browser) when a required value is missing
RUN for v in VITE_SERVER_URL VITE_FIREBASE_API_KEY VITE_FIREBASE_AUTH_DOMAIN VITE_FIREBASE_PROJECT_ID VITE_FIREBASE_APP_ID; do \
      eval "val=\$$v"; \
      if [ -z "$val" ]; then echo "ERROR: build arg $v is not set (see client/.env.example)" >&2; exit 1; fi; \
    done

COPY . .
RUN npm run build

# Stage 2: Caddy serves the static files and proxies /api to the backend
FROM caddy:2-alpine AS runtime

COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=builder /app/dist /srv

EXPOSE 80 443

# Checks the build is present and Caddy's local admin API answers. A request to
# port 80 is no use here: with a domain set, it only tests the HTTPS redirect.
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD test -f /srv/index.html && wget -q -O /dev/null http://127.0.0.1:2019/config/ || exit 1

# InterviewIQ.AI — AI Mock Interview System

A full-stack, AI-powered mock interview platform built with React, Express, **Neon Serverless PostgreSQL (Prisma)**, Firebase Authentication, and Google Gemini.

Candidates sign in with Google, optionally upload a PDF resume for AI extraction, configure their target role/experience/category, complete a timed text or voice interview with browser speech synthesis & speech recognition, and review comprehensive per-question and aggregate performance reports.

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, Tailwind CSS 4 (`@tailwindcss/vite`), Redux Toolkit 2, Axios, Firebase Auth 12, Motion, Lucide/React Icons |
| Backend | Node.js, Express 4, Prisma ORM 6 (`@prisma/client`), Pino (`pino`, `pino-http`), JSON Web Tokens (`jsonwebtoken`), Cookie Parser, Helmet, CORS, Express Rate Limit, Firebase Admin SDK 13, Multer 2, `pdfjs-dist` |
| Database | Neon Serverless PostgreSQL (`users`, `resumes`, `interviews`, `questions`, `answers`, `credit_transactions`, `refresh_tokens`) |
| AI Provider | Google Gemini (`https://generativelanguage.googleapis.com/v1beta/models/<GEMINI_MODEL>:generateContent`, default `gemini-2.5-flash-lite`) in `server/services/openRouter.service.js` (45s timeout + one retry on 429/5xx) |

> `client/` and `server/` are two independent npm packages (no workspace tooling). Install and run commands separately in each directory.

## Prerequisites

- Node.js 20+ (LTS recommended)
- A [Neon](https://neon.com/) PostgreSQL project (pooled `DATABASE_URL` + direct `DIRECT_URL`)
- Firebase project with Google Sign-In enabled + Firebase Admin service account credentials
- Google Gemini API key (`GEMINI_API_KEY`)

## Neon PostgreSQL & Environment Setup

### 1. Neon Connection Strings

In your Neon Console:
1. Copy the **pooled** connection string (hostname includes `-pooler` with `?sslmode=require`) into `DATABASE_URL`.
2. Copy the **direct** (non-pooled) connection string into `DIRECT_URL` (used by Prisma Migrate).

### 2. Backend (`server/.env`)

Copy `server/.env.example` to `server/.env` and configure:

```env
PORT=8000
NODE_ENV=development
CLIENT_URL=http://localhost:5173

# Neon Serverless PostgreSQL
DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler/DBNAME?sslmode=require
DIRECT_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require

# JWT Secrets
JWT_ACCESS_SECRET=your-super-secret-access-jwt-key-change-in-production
JWT_REFRESH_SECRET=your-super-secret-refresh-jwt-key-change-in-production

# Firebase Admin SDK
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-project.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_PRIVATE_KEY_HERE\n-----END PRIVATE KEY-----\n"

# Google Gemini API
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-2.5-flash-lite

# Razorpay Credit Packs (optional — server boots without these; /api/payment/* returns 503 when unset)
RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxxxx
RAZORPAY_KEY_SECRET=your-razorpay-key-secret
RAZORPAY_WEBHOOK_SECRET=your-razorpay-webhook-secret
```

> The server **validates its environment on boot** (`server/config/loadEnv.js` / `server/config/env.js`) and exits with a list of anything missing or malformed. In production, the JWT secret must be 32+ characters and not a placeholder. Keep `FIREBASE_PRIVATE_KEY` with literal `\n` escapes; the server converts `\\n` to newlines at runtime.
>
> **Razorpay Webhooks & Policy Pages**: Point your Razorpay webhook to `POST <API_ORIGIN>/api/payment/webhook` (events: `payment.captured`, `payment.failed`) using the same `RAZORPAY_WEBHOOK_SECRET`. Public KYC policy pages are served at `/privacy-policy`, `/terms-of-service`, `/refund-policy`, and `/connect`.

### 3. Frontend (`client/.env`)

Copy `client/.env.example` to `client/.env` and configure:

```env
VITE_SERVER_URL=http://localhost:8000
VITE_FIREBASE_API_KEY=your-firebase-api-key
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-firebase-project-id
VITE_FIREBASE_STORAGE_BUCKET=your-project.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:abcdef123456
```

## Installation & Development Commands

```bash
# Backend
cd server
npm install
npx prisma generate
npx prisma migrate deploy   # Applies SQL migrations to Neon PostgreSQL
npm run dev                 # Starts Express with nodemon on PORT (default 8000)

# Optional: seed a demo candidate
npm run prisma:seed

# Frontend (in a separate terminal)
cd client
npm install
npm run dev                 # Starts Vite dev server on http://localhost:5173
```

## Testing, Linting & Production Build

```bash
# Server automated tests (Jest + Supertest + relational Prisma test suite)
cd server
npm test

# Frontend lint & production build
cd client
npm run lint
npm run build
npm run preview
```

## Legacy MongoDB Data Migration

If migrating historical data from an existing MongoDB deployment to Neon PostgreSQL:

```bash
cd server
npm install --no-save mongodb
MONGODB_URL="mongodb+srv://..." DATABASE_URL="postgresql://..." node scripts/migrate-mongo-to-neon.js --dry-run
MONGODB_URL="mongodb+srv://..." DATABASE_URL="postgresql://..." node scripts/migrate-mongo-to-neon.js
```

The script uses deterministic UUIDs so it is safe to re-run without duplicating records and never modifies source MongoDB data.

## Observability (Dash0)

The API sends traces, metrics and logs over OTLP to an OpenTelemetry Collector (`otelcol.yaml`), which adds host metrics and forwards everything to Dash0. Custom spans: `gemini.askAi` and `pdf.extractText`.

Set in the root `.env`, then run `docker compose up -d --build`:

```env
DASH0_OTLP_ENDPOINT=   # OTLP/HTTP endpoint for your region, from Dash0 settings
DASH0_AUTH_TOKEN=      # auth token with ingest rights
```

Without `OTEL_EXPORTER_OTLP_ENDPOINT` the API runs with telemetry off. Outside Compose, start it with `npm start` (not `node server.js`) to load `server/instrumentation.js`. The Vercel deployment is not instrumented.

### Dash0 MCP

Lets an AI assistant query your telemetry. The URL is per region: `https://api.<region>.<cloud>.dash0.com/mcp` ([Dash0 MCP docs](https://www.dash0.com/docs/dash0/ai/mcp)).

- **OAuth (interactive):** add the server without an `Authorization` header. In Claude Code: `claude mcp add --transport http dash0 <url>`, then `/mcp` to sign in.
- **Token (CI or headless):** send `Authorization: Bearer <token>`. The token needs read access; an ingest-only token cannot query. Keep it in an environment variable, never in a committed `mcp.json`.

## Production Deployment & Docker

The production stack is a single-origin deployment behind **Caddy**:

- `web` (Caddy) terminates HTTPS, serves the built Vite SPA, and proxies `/api/*`
  to `backend` over the private Docker network.
- `backend` (Express + Prisma) is not published to the host; it runs
  `prisma migrate deploy` on startup.
- TLS certificates persist in the `caddy_data` volume.

### Deploy in four steps

```bash
# 1. Clone and configure
cp .env.example .env
# Edit .env: PUBLIC_URL, SITE_ADDRESS, DATABASE_URL, DIRECT_URL,
# JWT secrets, GEMINI_API_KEY, Firebase Admin + Firebase web config.

# 2. Point DNS at the server (A/AAAA record) and open ports 80 + 443.
#    Add the domain to Firebase Console -> Authentication -> Authorized domains.

# 3. Build and start
docker compose up -d --build

# 4. Verify
docker compose ps
curl -fsS https://YOUR_DOMAIN/api/health
docker compose logs -f web backend
```

Caddy obtains a Let's Encrypt certificate automatically when `SITE_ADDRESS` is a
real domain. For a local plain-HTTP run, set `PUBLIC_URL=http://localhost:8080`,
`SITE_ADDRESS=:80`, `HTTP_PORT=8080`, `HTTPS_PORT=8443`, then use:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

See [`DEPLOYMENT.md`](./DEPLOYMENT.md) for the full guide, updates, backups and
troubleshooting. Docker support lives in `docker-compose.yml`, `server/Dockerfile`
and `client/Dockerfile` (Caddy serves the SPA with history fallback).


## CI/CD (GitHub Actions)

`.github/workflows/deploy.yml` runs on every pull request to `main` and every push to `main`:

- `test-server`: `npm ci && npm test` in `server/`
- `test-client`: `npm ci && npm run lint && npm run build` in `client/`
- `validate-compose`: copies `.env.example` to `.env` and runs `docker compose config -q`
- `deploy`: only on a push to `main` (or a manual run on `main`) after all three pass. It SSHes into the VPS, runs `git fetch origin main && git reset --hard origin/main`, then `docker compose up -d --build --remove-orphans` (built natively on the ARM64 host), waits up to 60 s for the `backend` `/api/health` check to return 200, and prunes dangling images. Deploys are serialized with `concurrency: deploy-production`.

### One-time setup

1. On the VPS, clone the repo, create `.env` from `.env.example` (the deploy fails fast if it is missing), and make sure the deploy user is in the `docker` group (`sudo usermod -aG docker <user>`). Git on the VPS must be able to fetch `origin` without a prompt (public repo or a read-only deploy key).
2. In **GitHub → Settings → Secrets and variables → Actions**, add:

| Secret | Value |
| --- | --- |
| `VPS_HOST` | VPS hostname or IP |
| `VPS_USER` | SSH user (in the `docker` group) |
| `VPS_SSH_KEY` | Private key for that user (the public key goes in `~/.ssh/authorized_keys` on the VPS) |
| `VPS_PORT` | SSH port (defaults to `22` if unset) |
| `VPS_APP_DIR` | Absolute path of the clone on the VPS, where `.env` lives |

Note: `.env` is never touched by a deploy, and the Docker volumes are kept. Database migrations are not run by the deploy; run `cd server && npx prisma migrate deploy` yourself when a release adds one.

<div align="center">

# InterviewIQ.AI

**Practice real interviews out loud. Get scored, specific AI feedback on every answer, tailored to your resume.**

[![CI/CD](https://github.com/abhaynix/ai-mock-interview-system/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/abhaynix/ai-mock-interview-system/actions/workflows/deploy.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](#prerequisites)
[![K3s & Docker](https://img.shields.io/badge/K3s%20%26%20Docker-ARM64-2496ED?logo=docker&logoColor=white)](#quick-start)
[![OpenTelemetry](https://img.shields.io/badge/OpenTelemetry-Dash0-425CC7?logo=opentelemetry&logoColor=white)](./otelcol.yaml)

[**Live Demo**](https://ai-mock-interview-system-taupe.vercel.app) &nbsp;·&nbsp; [**Architecture Deep Dive**](./ARCHITECTURE.md) &nbsp;·&nbsp; [**Deployment Guide**](./DEPLOYMENT.md)

</div>

> **Trying the live app:** sign in with Google. A deployment without Firebase configured shows **Continue with Demo Account** instead (`POST /api/auth/demo`); the server refuses demo sign-in in production when Firebase is configured.

**On this page:** [At a glance](#at-a-glance) · [Architecture](#architecture) · [How it works](#how-it-works) · [Engineering highlights](#production-engineering-and-devops-highlights) · [Quick start](#quick-start) · [Environment variables](#environment-variables) · [Testing](#testing-and-verification) · [Contributing](#contributing) · [Security](#security) · [License](#license)

## At a glance

Sizing for a **single 2-core ARM64 / 12 GB RAM** host. These are engineering estimates derived from the resource limits, replica counts and provider quotas in this repository, not results of a published load test.

| Area | Figure | How it is achieved |
| --- | --- | --- |
| App and API concurrency | **~350–600** concurrent users | 2 to 4 API pods (HPA, 70% CPU target) behind Caddy `least_conn` |
| Free-tier AI concurrency | **~30–60** concurrent interviewees at **$0** API cost | Gemini + Groq + OpenRouter text providers with failover; free-tier quotas are set by each provider and can change |
| Repeat resume analysis | **< 100 ms** expected (vs. roughly 5–15 s cold: PDF parse + LLM) | Valkey cache keyed by SHA-256 of the extracted text, 24 h TTL |
| Deployments | **Zero-downtime** rolling updates | `RollingUpdate` with `maxSurge: 1`, `maxUnavailable: 0`; `linux/arm64` images built in CI and pushed to GHCR |

## Architecture

```mermaid
flowchart LR
  Browser["Browser<br/>React 19 + Web Speech API"] -->|"HTTPS"| Caddy["Caddy<br/>auto-TLS, zstd/gzip,<br/>dynamic a, least_conn"]
  Browser -.->|"Google ID token"| Firebase["Firebase Auth"]
  Caddy -->|"/api/*"| Pods["K3s backend pods<br/>Express, HPA 2 to 4"]
  Caddy -->|"static SPA"| Browser
  Pods --> Valkey[("Valkey<br/>rate limits, presence,<br/>resume cache")]
  Pods --> Neon[("Neon PostgreSQL<br/>via Prisma")]
  Pods --> LLM["Gemini / Groq / OpenRouter<br/>failover"]
  Pods -->|"OTLP"| OTel["OpenTelemetry Collector"]
  OTel --> Dash0["Dash0 (optional)"]
```

Request-by-request detail (auth and CSRF, resume pipeline, AI failover, rollouts, failure modes, trade-offs) lives in [ARCHITECTURE.md](./ARCHITECTURE.md).

## How it works

### For candidates

1. **Sign in with Google.** Firebase verifies the identity; the API sets HTTP-only session cookies. New accounts start with 100 credits.
2. **Add your resume once.** Upload a text-based PDF (up to 5 MB) or reuse the saved profile. The API extracts the text, asks an AI model to structure it, and generates questions tailored to your role, skills and projects.
3. **Take a timed interview by voice or text.** Where the browser supports it, speech recognition and text-to-speech run locally in the browser. If live recognition is unavailable or fails, the client records audio with `MediaRecorder` and the API transcribes it; typing is always available.
4. **Get an instant AI evaluation.** Every answer is scored with feedback, strengths, weaknesses and suggestions. Reports and history are saved, and a report can be exported to PDF.
5. **Earn referral credits.** Share your referral link; a new user who signs up through it and the referrer each receive **+200** credits. Codes expire after 24 hours or one use.

### For admins

1. **Sign in with Google.** Emails listed in `ADMIN_EMAILS` are given the admin role at sign-in; every `/api/admin` request is then re-checked against the database (`isAdmin`).
2. **Watch live presence.** Users report `in_interview`, `setting_up`, `editing_profile`, `viewing_report`, `browsing` or `idle`; the dashboard refreshes every 15 seconds while the tab is visible.
3. **Read funnel analytics.** Interview activity for rolling 24-hour, 7-day and 30-day windows.
4. **Control credits and review the audit trail.** Adjust a user's credits, edit or deactivate accounts and change roles, and inspect the audit log of admin actions.

## Production engineering and DevOps highlights

- **K3s on ARM64.** Backend, Caddy (`web`) and Valkey manifests in [`k8s/`](./k8s): [`hpa.yaml`](./k8s/hpa.yaml) (2 to 4 pods), [`pdb.yaml`](./k8s/pdb.yaml) (`minAvailable: 1`), [`networkpolicy.yaml`](./k8s/networkpolicy.yaml) (only backend pods reach Valkey on 6379), non-root pods with dropped capabilities, startup/readiness/liveness probes, and a `preStop` drain.
- **Edge.** [`client/Caddyfile`](./client/Caddyfile): automatic HTTPS, `zstd`/`gzip`, `dynamic a` discovery of every ready pod through the `backend-headless` Service, `least_conn`, passive and active health checks, a 6 MB request cap in front of the 5 MB upload limit, immutable caching of hashed assets.
- **AI resilience.** [`server/services/openRouter.service.js`](./server/services/openRouter.service.js): Gemini, Groq and OpenRouter rotation, 60-second provider cooldown after 429/5xx, bounded retries, and per-process semaphores (`MAX_AI_CONCURRENT`, `MAX_TRANSCRIBE_CONCURRENT`) that answer `503` with `Retry-After: 5` instead of queueing.
- **Resume pipeline.** [`server/services/pdfText.js`](./server/services/pdfText.js): `worker_threads` pool (`PDF_WORKERS`), 256 MB heap cap per worker, bounded queue and timeout, so PDF parsing never blocks the event loop. [`resumeCache.js`](./server/services/resumeCache.js) caches extraction results in Valkey.
- **Observability.** Pino JSON logs plus OpenTelemetry traces, metrics and logs through [`otelcol.yaml`](./otelcol.yaml) (memory-limited, batched, host metrics) to Dash0; entirely optional.
- **CI/CD.** [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml): server tests, client lint and build, Compose validation and `kubeconform` on every PR; on `main`, `linux/arm64` images to GHCR, then `kubectl apply` / `set image` / `rollout status` over SSH with automatic `rollout undo` on failure.
- **Security.** HTTP-only auth cookies, `csurf` CSRF protection, route-level rate limits (Valkey-backed when available), Firebase token verification, and database-verified admin checks. See [SECURITY.md](./SECURITY.md).

## Quick start

### Prerequisites

- Node.js **22+** for the backend (the PDF.js version needs modern Node APIs); Node.js 20+ is enough for the frontend.
- PostgreSQL (for example Neon): `DATABASE_URL` for runtime and `DIRECT_URL` for Prisma migrations.
- At least one AI key: Gemini, Groq or OpenRouter. Gemini is also needed for server-side audio transcription.
- A Firebase project with Google sign-in, Firebase Admin credentials for the server, and Firebase Web App settings for the client.

### Local development

```bash
cp .env.example .env            # fill in DATABASE_URL, DIRECT_URL, an AI key, Firebase Admin, JWT_ACCESS_SECRET

cd server
cp ../.env .env
npm ci
npm run prisma:migrate:deploy
npm run dev                     # API on :8000
```

In a second terminal:

```bash
cd client
cp .env.example .env            # VITE_SERVER_URL=http://localhost:8000 plus the four required VITE_FIREBASE_* values
npm ci
npm run dev                     # usually http://localhost:5173
```

Add the Vite origin to Firebase Authentication's authorized domains if sign-in is blocked.

### Docker Compose

Builds on the host architecture and runs two API replicas, Valkey and Caddy (the OpenTelemetry collector is an optional profile).

```bash
cp .env.example .env && chmod 600 .env     # set PUBLIC_URL, SITE_ADDRESS, database, secrets, AI and Firebase values
docker compose config -q
docker compose up -d --build
curl -fsS https://YOUR_DOMAIN/api/health   # 200 only while PostgreSQL is reachable
```

### K3s production

```bash
curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="server --disable traefik --write-kubeconfig-mode 644" sh -
kubectl apply -f k8s/namespace.yaml
# create the interviewiq-secrets Secret, set CLIENT_URL and SITE_ADDRESS in k8s/configmap.yaml, then:
kubectl apply -f k8s/
kubectl -n interviewiq get pods,hpa
```

K3s runs with `--disable traefik` so Caddy can own ports 80/443. The full VPS walkthrough (secrets, GHCR access, required repository secrets, rollbacks) is in [DEPLOYMENT.md](./DEPLOYMENT.md#k3s-deployment-cicd) and [k8s/README.md](./k8s/README.md).

HTTPS is required in production: auth cookies are `Secure`, and browsers need a secure context for microphone access and speech recognition.

## Environment variables

`VITE_*` values are public and embedded in the client bundle; never put server secrets in them. The root [`.env.example`](./.env.example) covers the server and Compose; [`client/.env.example`](./client/.env.example) is for running the frontend alone.

<details>
<summary>Full Environment Variables Reference</summary>

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `DATABASE_URL` | Yes | None | PostgreSQL connection string used by Prisma at runtime. Use Neon's pooled (`-pooler`) URL with `sslmode=require&connection_limit=10&connect_timeout=15&pool_timeout=15`. |
| `DIRECT_URL` | Yes for migrations | None | Direct PostgreSQL URL used by Prisma migrations and required by the backend container startup script. |
| `TRUST_PROXY_HOPS` | No | `1` | Reverse proxies in front of Express. `1` for Caddy alone, `2` for Cloudflare + Caddy, so each visitor is rate-limited by real client IP. |
| `CLIENT_URL` | Yes (server) | None | Allowed browser origin(s), comma-separated. Compose sets it from `PUBLIC_URL`. |
| `JWT_ACCESS_SECRET` | Yes | None | Access-token signing key; use a unique value of at least 32 characters in production. |
| `JWT_REFRESH_SECRET` | No | Falls back to `JWT_SECRET` | Refresh-token signing key. Use a separate production secret. |
| `JWT_SECRET` | No | None | Legacy signing-key fallback when the specific JWT secret is unset. |
| `GEMINI_API_KEY` | One AI key required | None | Google Gemini API key. Optional for text operations if `GROQ_API_KEY` or `OPENROUTER_API_KEY` is configured; still needed for audio transcription. |
| `GEMINI_MODEL` | No | `gemini-3.5-flash-lite` | Primary Gemini model. |
| `GEMINI_FALLBACK_MODELS` | No | None in server; Compose supplies fallback models | Comma-separated fallback model names. |
| `GROQ_API_KEY` | No | None | Enables Groq as an AI text provider. |
| `GROQ_MODEL` | No | `llama-3.3-70b-versatile` | Groq model. |
| `OPENROUTER_API_KEY` | No | None | Enables OpenRouter as an AI text provider. |
| `OPENROUTER_MODEL` | No | `meta-llama/llama-3.3-70b-instruct:free` | OpenRouter model. |
| `MAX_AI_CONCURRENT` | No | `25` | Maximum in-flight text-generation calls per API process; excess requests return 503. |
| `MAX_TRANSCRIBE_CONCURRENT` | No | `5` | Maximum in-flight audio transcription calls per API process; excess requests return 503. |
| `PDF_WORKERS` | No | `2` | Concurrent PDF parsing worker threads per API process (Compose sets `1`). |
| `AI_TIMEOUT_MS` | No | 45000 | AI provider request timeout in milliseconds. |
| `AI_REQUEST_TIMEOUT_MS` | No | 45000 | Legacy alias used if `AI_TIMEOUT_MS` is unset. |
| `AI_RETRY_DELAY_MS` | No | 1000 | Base delay in milliseconds for retrying transient AI request failures. |
| `AI_STUDIO_MOCK_AI` | No | Enabled automatically when local AI configuration is missing | Internal local fallback flag; set to `true` to use mock AI responses. |
| `FIREBASE_PROJECT_ID` | Yes | None | Firebase project identifier for Firebase Admin authentication. |
| `FIREBASE_CLIENT_EMAIL` | Yes | None | Firebase Admin service-account email. |
| `FIREBASE_PRIVATE_KEY` | Yes | None | Firebase Admin service-account private key; preserve literal `\n` escapes in environment files. |
| `PORT` | No | `3000` (Compose: `8000`) | Express listening port. |
| `NODE_ENV` | No | `development` | Runtime environment; Compose sets `production`. |
| `COOKIE_SAME_SITE` | No | `lax` outside production; `none` in production (Compose defaults to `lax`) | Auth-cookie SameSite policy (`lax`, `strict`, or `none`). |
| `ADMIN_EMAILS` | No | Repository-configured allowlist | Comma-separated email allowlist for admin assignment. |
| `DEFAULT_ADMIN_EMAILS` | No | None | Optional additional/default admin email list used by auth configuration. |
| `RAZORPAY_KEY_ID` | No | None | Enables Razorpay payment integration when payment configuration is complete. |
| `RAZORPAY_KEY_SECRET` | No | None | Razorpay API secret. |
| `RAZORPAY_WEBHOOK_SECRET` | No | None | Razorpay webhook signature secret. |
| `REDIS_URL` | No | Set by Compose to `redis://valkey:6379` | Optional Redis-compatible shared state for rate limits, presence, and the resume cache. Without it, process-local fallbacks are used and resumes are not cached. |
| `LOG_LEVEL` | No | `info` (`silent` in tests) | Pino log level. |
| `SHUTDOWN_TIMEOUT_MS` | No | `10000` | Graceful-shutdown timeout. |
| `STRICT_ENV` | No | `false` | Set to `true` to fail startup for invalid or missing configuration instead of using local fallback behavior. |
| `PUBLIC_URL` | Yes (Compose) | Required by Compose; `.env.example` uses an example domain | Public origin used for the frontend API URL and server CORS origin. |
| `SITE_ADDRESS` | No | `:80` | Caddy site address; use a real bare hostname for automatic HTTPS. |
| `HTTP_PORT` | No | `80` | Host port mapped to Caddy HTTP. |
| `HTTPS_PORT` | No | `443` | Host port mapped to Caddy HTTPS (TCP and UDP). |
| `DASH0_OTLP_ENDPOINT` | No | Disabled | Enables the Compose OpenTelemetry collector export to the configured endpoint. |
| `DASH0_AUTH_TOKEN` | No | Empty | Dash0 ingest token passed to the optional collector. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No | Disabled | OpenTelemetry export endpoint; Compose derives it when `DASH0_OTLP_ENDPOINT` is set. |
| `OTEL_SERVICE_NAME` | No | `ai-mock-interview-api` | OpenTelemetry service name. |
| `VITE_SERVER_URL` | Yes (frontend build) | Compose uses `PUBLIC_URL` | API base URL baked into the frontend build. |
| `VITE_API_URL` | No | None | Legacy frontend alias for `VITE_SERVER_URL`. |
| `VITE_FIREBASE_API_KEY` | Yes (frontend build) | None | Firebase Web App API key. |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes (frontend build) | None | Firebase Web App auth domain. |
| `VITE_FIREBASE_PROJECT_ID` | Yes (frontend build) | None | Firebase Web App project ID. |
| `VITE_FIREBASE_APP_ID` | Yes (frontend build) | None | Firebase Web App application ID. |
| `VITE_FIREBASE_STORAGE_BUCKET` | No | None | Optional Firebase Web App storage bucket setting. |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | No | None | Optional Firebase Web App messaging sender ID. |
| `VITE_BRAND_NAME` | No | `PrepVisor` | Frontend brand label. |
| `VITE_SUPPORT_EMAIL` | No | Repository-configured support address | Support contact displayed by the frontend. |
| `VITE_SITE_URL` | No | Live demo URL | Public origin (build time) for canonical URLs, `sitemap.xml`, `robots.txt`, `llms.txt` and JSON-LD. Set it to the production URL. |
| `VITE_COOKIE_DOMAIN` | No | Browser default | Optional domain attribute for frontend auth-cookie configuration. |
| `MONGODB_URL` | No | None | Source MongoDB URL used only by the optional legacy MongoDB-to-PostgreSQL migration script. |
| `VERCEL` | No | Set by Vercel | Platform flag that changes frontend serving behavior. |
| `VERCEL_PROJECT_PRODUCTION_URL` | No | Set by Vercel | Used to infer `CLIENT_URL` when deploying on Vercel. |
| `VERCEL_URL` | No | Set by Vercel | Fallback Vercel hostname used to infer `CLIENT_URL`. |
| `VERCEL_BRANCH_URL` | No | Set by Vercel | Branch-preview hostname, also used to infer allowed origins on Vercel. |

</details>

## Testing and verification

```bash
cd server && npm test
cd ../client && npm run lint && npm run build
cd .. && docker compose config -q      # needs a root .env; start from .env.example
```

The server suite (Jest) covers authentication and sessions, CSRF and cookies, rate limiting, PDF workers, the resume cache, AI failover, referrals, payments, admin tooling, graceful shutdown and the K3s manifests (`server/__tests__/k8s.test.js`). Health check: `GET /api/health` returns `200` only while PostgreSQL is reachable, otherwise `503` (the database result is cached for 5 seconds).

Route groups: `/api/auth`, `/api/user`, `/api/interview`, `/api/resume`, `/api/payment`, `/api/admin`, `/api/health`, `/api/csrf-token`.

## Contributing

1. Fork the repository and create a focused branch from `main`.
2. Run `npm ci` in `server/` and `client/`.
3. Run the checks above that are relevant to your change.
4. Open a pull request against `main` describing the behavior change, any environment or migration changes, and screenshots for visible UI changes.

Keep pull requests scoped, add tests for behavior changes, and never commit credentials, populated `.env` files or build output.

## Security

Report vulnerabilities privately as described in [SECURITY.md](./SECURITY.md). Please do not open public issues or pull requests for security problems.

## License

Apache License 2.0. See [LICENSE](./LICENSE).

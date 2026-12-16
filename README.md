# InterviewIQ.AI

[![Live Demo](https://img.shields.io/badge/Live-Demo-0A7B63?logo=vercel&logoColor=white)](https://ai-mock-interview-system-taupe.vercel.app)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](./LICENSE)
[![CI/CD](https://github.com/abhaynix/ai-mock-interview-system/actions/workflows/deploy.yml/badge.svg?branch=main)](https://github.com/abhaynix/ai-mock-interview-system/actions/workflows/deploy.yml)
[![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](#prerequisites)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](#production-deployment)

InterviewIQ.AI is an open-source mock-interview platform for resume-aware, timed voice or text interviews, structured AI feedback, and exportable reports. Sign in with Google; demo sign-in is available only when enabled by the deployment.

## Why This Project Stands Out: Engineering and DevOps Highlights

- **K3s delivery:** API HPA scales from 2 to 4 pods; a PodDisruptionBudget preserves one available pod during drains; NetworkPolicy restricts Valkey access to backend pods; Deployments use `maxSurge: 1` and `maxUnavailable: 0`.
- **Two-core ARM64 tuning:** Caddy uses `zstd`/`gzip`, immutable hashed-asset caching, DNS-based `dynamic a` discovery, and `least_conn`. Each API replica uses one PDF worker; Compose caps it at 3 GiB container memory and a 2 GiB Node heap (K3s caps the backend pod at 2 GiB). Caddy and Valkey are capped at 512 MiB and 256 MiB.
- **AI resilience:** Gemini, Groq, and OpenRouter text providers are selected with failover and a 60-second provider cooldown. Concurrency semaphores reject saturation with `503 Retry-After`; Valkey caches resume extraction by SHA-256 digest for 24 hours. Free-tier availability depends on each provider.
- **Observability and security:** Optional OpenTelemetry export flows through the Collector to Dash0; Pino emits JSON logs. CSRF protection and route-level rate limits protect API requests. GitHub Actions tests, validates, builds `linux/arm64` images to GHCR, and deploys to K3s.

## System Architecture

```mermaid
flowchart LR
  Browser["Browser: React 19 + Web Speech API"] --> Caddy["Caddy: Auto-HTTPS + least_conn"]
  Caddy --> Pods["K3s backend pods: HPA 2 to 4"]
  Pods --> Valkey["Valkey"]
  Pods --> Postgres["Neon PostgreSQL via Prisma"]
  Pods --> LLM["Gemini / Groq / OpenRouter"]
  Pods --> OTel["OpenTelemetry Collector"]
  OTel --> Dash0["Dash0 (optional)"]
```

## How It Works

**Candidate flow:** Sign in with Google, upload a resume once or use a saved profile, then start a timed voice or text interview. Browser speech recognition is used where available, with recorded-audio transcription as a fallback. Get per-answer AI feedback and a final report you can export to PDF; referral codes can earn credits.

**Admin flow:** A Google account on the configured admin email allowlist receives admin access at sign-in. The dashboard shows recent user presence (including in-interview, profile-editing, and idle states), interview activity over the last 24 hours, 7 days, and 30 days, and tools for account, credit, and audit-log management.

## Contents

- [Why This Project Stands Out](#why-this-project-stands-out-engineering-and-devops-highlights)
- [System Architecture](#system-architecture)
- [How It Works](#how-it-works)
- [Features](#features)
- [Technology and project structure](#technology-and-project-structure)
- [Prerequisites](#prerequisites)
- [Local development](#local-development)
- [Production deployment](#production-deployment)
- [Environment variables](#environment-variables)
- [API overview and verification](#api-overview-and-verification)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Features

- Timed AI mock interviews with browser speech recognition and text-to-speech (browser support required).
- PDF resume text extraction using `pdfjs-dist` in worker threads, followed by AI-assisted profile extraction and question generation.
- Per-answer AI scoring, interview feedback, and report/history views; export interview reports to PDF.
- Firebase Google authentication, secure session cookies, credit tracking, and optional Razorpay credit purchases.
- Saved candidate profiles, referral codes, activity tracking, and an admin dashboard with audit and usage views.
- Dark/light appearance preferences and responsive interview, account, and legal pages.

## Technology and project structure

| Area | Technologies |
| --- | --- |
| Frontend | React 19, Vite, React Router, Tailwind CSS 4, Redux Toolkit, Firebase Web SDK |
| Backend | Node.js, Express, Prisma, PostgreSQL, Firebase Admin, Google Gemini, `pdfjs-dist` |
| Operations | Docker Compose, Caddy (HTTPS and API proxy), GitHub Actions |

`client/` and `server/` are separate npm packages; install dependencies in each directory. The application database is PostgreSQL (for example, Neon), accessed through Prisma. MongoDB is not part of the current application or Docker Compose stack.

```text
.
├── client/                 # React SPA, Vite config, Dockerfile, Caddyfile
├── server/                 # Express API, Prisma schema/migrations, tests
├── .github/workflows/      # CI and main-branch deployment workflow
├── docker-compose.yml      # Production Caddy + API services
├── ARCHITECTURE.md         # Architecture and implementation notes
├── DEPLOYMENT.md           # Detailed production deployment guide
└── SECURITY.md             # Security policy and private reporting
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for additional implementation detail.

## Prerequisites

- Node.js **22 or newer** for the backend (the PDF.js version requires modern Node APIs); Node.js 20 or newer is sufficient for the frontend.
- npm, PostgreSQL, and a database connection. Prisma migrations require a direct database URL; a pooled URL can be used for runtime connections.
- At least one supported AI provider key: Google Gemini, Groq, or OpenRouter. Gemini is required for server-side audio transcription.
- A Firebase project with Google sign-in enabled, Firebase Admin service-account credentials for the server, and Firebase Web App configuration for the client.
- For the production Compose deployment: Docker Engine with the Compose plugin, a DNS name, and inbound TCP ports 80 and 443.

## Local development

1. Configure the root environment file (the API loads it from the repository root):

   ```bash
   cp .env.example .env
   ```

   Fill in `DATABASE_URL`, `DIRECT_URL`, at least one AI key (`GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENROUTER_API_KEY`), `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`. Set `JWT_ACCESS_SECRET` to a unique secret (32 or more characters for production), and keep literal `\n` sequences in the quoted Firebase private key. The template sets `CLIENT_URL=http://localhost:5173`, `PORT=8000`, and `NODE_ENV=development`.

2. Install backend dependencies and apply the checked-in migrations:

   ```bash
   cd server
   cp ../.env .env
   npm ci
   npm run prisma:migrate:deploy
   npm run dev
   ```

   Keep this terminal running. The API listens on port 8000.

3. In a second terminal, configure and start the frontend:

   ```bash
   cd client
   cp .env.example .env
   ```

   Set `VITE_SERVER_URL=http://localhost:8000` and the required Firebase Web App values: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_APP_ID`. Then run:

   ```bash
   npm ci
   npm run dev
   ```

   Open the Vite URL printed in the terminal (normally `http://localhost:5173`). Add that origin to Firebase Authentication's authorized domains if needed.

## Production deployment

The Compose stack builds the API and frontend locally on the host architecture and runs the API behind Caddy. It supports ARM64 and x86-64 Docker hosts; there is no architecture-specific build step.

1. Clone the repository, configure DNS to point at the host, then set up the root environment file:

   ```bash
   cp .env.example .env
   chmod 600 .env
   ```

   Edit `.env` before starting services. Set `PUBLIC_URL` to the public HTTPS origin and `SITE_ADDRESS` to its bare hostname. Configure PostgreSQL URLs, JWT secrets, at least one AI provider key, Firebase Admin credentials, and required Firebase Web App build settings. Add the hostname to Firebase Authentication's authorized domains.

2. Validate and start the stack:

   ```bash
   docker compose config -q
   docker compose up -d --build
   ```

3. Check service status and the public API:

   ```bash
   docker compose ps
   curl -fsS https://YOUR_DOMAIN/api/health
   ```

   Replace `YOUR_DOMAIN` with the same hostname configured in `.env`. The health endpoint returns HTTP 200 only when the API can reach PostgreSQL.

Caddy obtains and renews TLS certificates for a real `SITE_ADDRESS`. HTTPS is required in production: the server marks authentication cookies `Secure`, and browsers generally require a secure context for microphone access and `SpeechRecognition`. Keep ports 80 and 443 reachable so Caddy can issue/renew certificates and redirect HTTP to HTTPS. For same-site Caddy deployments, `COOKIE_SAME_SITE=lax` is appropriate.

**Database and storage:** PostgreSQL is external to this Compose file; it does not create a MongoDB service or database volume. Size and back up the PostgreSQL service for your expected users, interview history, and retention needs. Compose persists Caddy state in `caddy_data` and `caddy_config`; container JSON logs are capped at 10 MB per file and three files. Review your host's Docker image/build-cache storage separately.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for DNS, firewall, environment, and deployment workflow details.

### Scaling and AI provider failover

The Compose stack is configured for a two-core ARM64 / 12 GB host:

- Valkey provides shared rate-limit, presence, and 24-hour resume-extraction cache state for the API replicas.
- Two API replicas run behind Caddy. Caddy uses `least_conn` and active `/api/health` checks every 10 seconds (5-second timeout). Each replica has a 3 GiB container memory limit, a 2 GiB Node heap, and one PDF worker; Caddy is capped at 512 MiB, Valkey at 256 MiB, and the optional OpenTelemetry collector at 256 MiB.
- Both replicas use separate Prisma pools. For Neon, add `connection_limit=10` to the pooled `DATABASE_URL` so the replicas use at most 20 pooled connections.
- AI text requests rotate among configured Gemini, Groq, and OpenRouter keys. Providers returning 429 or 5xx are put in a 60-second cooldown before the next request. Groq defaults to `llama-3.3-70b-versatile`; OpenRouter defaults to `meta-llama/llama-3.3-70b-instruct:free`. Provider free-tier availability and quotas can change. Audio transcription uses Gemini.
- `MAX_AI_CONCURRENT` (25) and `MAX_TRANSCRIBE_CONCURRENT` (5) limit outbound calls per API replica. Saturated calls return 503 with `Retry-After: 5` instead of queueing.
- Resume extraction results are cached in Valkey by a SHA-256 digest of the extracted text for 24 hours. If Valkey is unavailable, analysis continues without using the cache.

### K3s and CI/CD

For a single-node K3s host, the manifests in [`k8s/`](./k8s) run Caddy, the API (2 to 4 pods via a HorizontalPodAutoscaler at 70% CPU, with a PodDisruptionBudget), and Valkey (reachable only from backend pods through a NetworkPolicy). On every push to `main`, the GitHub Actions workflow runs the tests, validates the manifests, builds `linux/arm64` images, pushes them to GHCR and rolls them out with `kubectl apply`, `kubectl set image` and `kubectl rollout status`.

```bash
curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="server --disable traefik --write-kubeconfig-mode 644" sh -
kubectl apply -f k8s/namespace.yaml
kubectl -n interviewiq create secret generic interviewiq-secrets --from-env-file=.env   # credentials only; non-secret settings live in k8s/configmap.yaml
kubectl apply -f k8s/
kubectl get pods,hpa -n interviewiq
```

See [DEPLOYMENT.md](./DEPLOYMENT.md#k3s-deployment-cicd) and [k8s/README.md](./k8s/README.md) for the required repository secrets and private-image setup.

## Environment variables

The table includes variables read by the application, frontend build, or root Compose configuration. **Required** refers to a production deployment; values supplied by Compose are identified in the default column. Do not commit populated secret values.

<details>
<summary>Full Environment Variables Reference</summary>

| Variable | Required | Default | Description |
| --- | :---: | --- | --- |
| `DATABASE_URL` | Yes | None | PostgreSQL connection string used by Prisma at runtime. With two replicas, add `connection_limit=10` to Neon's pooled URL. |
| `DIRECT_URL` | Yes for migrations | None | Direct PostgreSQL URL used by Prisma migrations and required by the backend container startup script. |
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
| `VITE_COOKIE_DOMAIN` | No | Browser default | Optional domain attribute for frontend auth-cookie configuration. |
| `MONGODB_URL` | No | None | Source MongoDB URL used only by the optional legacy MongoDB-to-PostgreSQL migration script. |
| `VERCEL` | No | Set by Vercel | Platform flag that changes frontend serving behavior. |
| `VERCEL_PROJECT_PRODUCTION_URL` | No | Set by Vercel | Used to infer `CLIENT_URL` when deploying on Vercel. |
| `VERCEL_URL` | No | Set by Vercel | Fallback Vercel hostname used to infer `CLIENT_URL`. |

</details>

`VITE_*` values are public and embedded in the built client bundle; never put server secrets in them. The root `.env.example` is the production/Compose and server template; `client/.env.example` is for running the frontend package independently. Compose sets `REDIS_URL` for Valkey automatically.

## API overview and verification

| Route group | Purpose |
| --- | --- |
| `/api/auth` | Google/demo sign-in, session, logout, and refresh endpoints. |
| `/api/user` | Current user, profile/resume, activity, and referrals. |
| `/api/interview` | Resume analysis, question generation, answer submission/transcription, reports, history, and dashboard data. |
| `/api/resume` | Resume analysis endpoint. |
| `/api/payment` | Credit packs, Razorpay order creation and verification, and webhook handling. |
| `/api/admin` | Admin overview, user management, credit adjustments, and audit logs. |
| `/api/health` | Database-aware health check for monitoring and deployment checks. |
| `/api/csrf-token` | CSRF token for state-changing API requests. |

Run the current automated checks from the repository root:

```bash
cd server && npm test
cd ../client && npm run lint && npm run build
cd .. && docker compose config -q
```

The Compose configuration check expects a configured root `.env`; start from `.env.example` and fill in the required values.

## Contributing

Contributions are welcome:

1. Fork the repository and create a focused feature branch from `main`.
2. Install dependencies with `npm ci` in both `server/` and `client/`.
3. Run the server tests, client lint/build, and Compose configuration check relevant to your changes.
4. Open a pull request against `main`. Describe the behavior change, note any environment or migration changes, and include screenshots for visible UI changes.

Keep pull requests scoped, add or update tests for behavior changes, and never commit credentials, populated `.env` files, or generated build artifacts.

## Security

Please report vulnerabilities privately using the process in [SECURITY.md](./SECURITY.md). Do not report security issues in public issues or pull requests.

## License

This repository is licensed under the [Apache License 2.0](./LICENSE).

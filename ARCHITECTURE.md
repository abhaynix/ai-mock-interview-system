# Architecture — InterviewIQ.AI

InterviewIQ.AI is a React 19/Vite single-page application backed by an Express API, Prisma, and PostgreSQL. Docker Compose supports host-based deployment; the production CI/CD path builds ARM64 images and deploys to a single-node K3s cluster.

## Component and Data Flow

```mermaid
flowchart LR
  Browser["React 19 + Vite"] -->|"HTTPS, session cookie, CSRF token"| Caddy["Caddy edge"]
  Caddy -->|"API proxy / least_conn"| Backend["Express API pods"]
  Browser -->|"Google ID token"| Firebase["Firebase Authentication"]
  Backend -->|"verify ID token"| FirebaseAdmin["Firebase Admin SDK"]
  Backend --> Prisma["Prisma"]
  Prisma --> Postgres["Neon PostgreSQL"]
  Backend --> Valkey["Valkey: rate limits, presence, cache"]
  Backend --> AI["Gemini / Groq / OpenRouter"]
  Backend --> Collector["OpenTelemetry Collector"]
  Collector --> Dash0["Dash0 (optional)"]
```

### Authentication and API protection

The browser signs in with Google through Firebase and sends its ID token to the API. Firebase Admin verifies the token; the API issues an HttpOnly session cookie and uses it to authorize subsequent requests. Mutating API requests also carry a CSRF token issued by the API. Caddy serves the SPA and proxies `/api/*` on the same origin; the application additionally applies route-level rate limits.

### Resume analysis: PDF workers and cache

The client submits a text-based PDF. The backend extracts its text in a bounded `worker_threads` pool rather than parsing it on the Express event loop. AI-assisted extraction structures the resume data for profile setup. The resulting analysis is cached in Valkey for 24 hours under a SHA-256 digest of the extracted text. Valkey is an optimization, not the source of truth; cache failure degrades to a miss.

### Live interviews and AI failover

The API persists interview sessions, answers, scores, and reports in PostgreSQL through Prisma. Text generation and answer evaluation use the configured Gemini, Groq, and OpenRouter text providers. The service rotates across configured providers and cools down providers that return transient errors for 60 seconds. Audio transcription uses Gemini. Per-process semaphores bound concurrent AI and transcription requests; when saturated, the API responds with `503` and `Retry-After` rather than building an unbounded queue.

### Admin presence and analytics

Authenticated clients send activity updates for states such as `in_interview`, `editing_profile`, `viewing_report`, and `idle`. Valkey shares short-lived presence between API replicas; the admin overview is refreshed every 15 seconds. The dashboard aggregates interview activity for rolling 24-hour, 7-day, and 30-day windows and provides account, credit-adjustment, and audit-log controls. PostgreSQL stores durable users, interviews, credits, and audit records.

## Production and Delivery

- **Edge:** Caddy serves the built Vite assets, provides automatic HTTPS for a configured hostname, compresses responses with zstd/gzip, and proxies API traffic using `least_conn`. Hashed assets receive immutable caching; application routes are not long-term cached.
- **API and state:** Express runs behind Caddy. PostgreSQL is the durable database; Valkey is shared ephemeral state for rate limits, presence, and resume caching. K3s NetworkPolicy permits only backend pods to connect to Valkey.
- **K3s scaling:** The backend baseline is two pods, with an HPA range of 2–4 at a 70% CPU target and a PodDisruptionBudget requiring one available pod. Backend and web Deployments roll out with `maxSurge: 1` and `maxUnavailable: 0`. Health probes gate readiness; the backend has a graceful termination window.
- **Observability:** Pino writes structured JSON logs. When configured, the OpenTelemetry Collector receives application telemetry, adds host metrics, and exports traces, metrics, and logs to Dash0.
- **CI/CD:** Pull requests run server tests, client lint/build, Compose validation, and Kubernetes manifest validation. Pushes to `main` build and publish `linux/arm64` images to GHCR, then deploy them to K3s and wait for rollouts; a failed rollout triggers an undo.

The deployment guide describes a single-node K3s target. HPA can add backend pods within that node's available resources; it does not by itself provide multi-node or zone-level availability. Docker Compose is the alternative host deployment, configured for two API replicas on a two-core ARM64 host.

## Engineering Trade-offs and Scaling Decisions

### Prefer browser-native speech recognition

Where supported, `SpeechRecognition` transcribes speech in the browser, keeping the common voice path off the API and avoiding a server-hosted speech model. If the browser lacks that API or live recognition fails, the client can record audio with `MediaRecorder` and submit it for Gemini transcription. Text entry remains available as another fallback.

### Discover API pods through `backend-headless`

Caddy's `dynamic a` upstream resolves DNS records and load-balances across individual backend pod addresses. The `backend-headless` Service returns addresses for ready pods instead of a ClusterIP virtual address, so Caddy can discover pod endpoints and stop routing to pods removed from readiness during rollout. Caddy refreshes this DNS set periodically; the pod's pre-stop delay allows that update before shutdown.

### One PDF worker per API replica

PDF.js parsing can consume CPU and block the event loop if performed on the request thread. The API moves parsing into worker threads and bounds the queue. With two API replicas on a two-core ARM64 host, `PDF_WORKERS=1` gives each replica one parsing worker instead of oversubscribing the host; worker memory limits and queue bounds also constrain upload bursts. The default outside the deployment configuration is two workers.

### Bound resources and external calls

Container memory limits and Node heap caps keep the API, Caddy, Valkey, and optional collector within the host's budget. AI and transcription semaphores cap in-flight provider calls per API process and fail quickly with a retry hint when full. This favors predictable latency and resource use over accepting unlimited queued work. Valkey remains ephemeral, while PostgreSQL is authoritative for application records.

## Related Files

- [`docker-compose.yml`](./docker-compose.yml) — host deployment, Valkey, optional collector, resource caps.
- [`client/Caddyfile`](./client/Caddyfile) — edge proxy, DNS upstream behavior, compression, and asset caching.
- [`server/services/openRouter.service.js`](./server/services/openRouter.service.js) — provider selection, cooldown, and concurrency controls.
- [`server/services/pdfText.js`](./server/services/pdfText.js) — bounded PDF worker pool.
- [`server/services/resumeCache.js`](./server/services/resumeCache.js) — SHA-256 Valkey cache.
- [`k8s/`](./k8s/) — K3s deployments, services, HPA, PDB, NetworkPolicy, and collector.
- [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) — CI, ARM64 image build, and K3s deployment.
- [`DEPLOYMENT.md`](./DEPLOYMENT.md) — deployment setup and operations.

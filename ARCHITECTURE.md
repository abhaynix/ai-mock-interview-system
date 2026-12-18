# Architecture: InterviewIQ.AI

A system-design reference for the platform as it exists on `main`. For setup steps see [DEPLOYMENT.md](./DEPLOYMENT.md); for a product overview see [README.md](./README.md).

**Contents:** [Topology](#1-system-topology) · [Auth and CSRF](#2-auth-and-csrf) · [Resume pipeline](#3-resume-pipeline) · [Live interview and AI failover](#4-live-interview-and-multi-llm-failover) · [K3s edge and rollouts](#5-k3s-edge-and-zero-downtime-rollouts) · [Admin presence](#6-admin-presence-and-analytics) · [Trade-offs](#7-engineering-trade-offs) · [Failure modes](#8-failure-modes-and-graceful-degradation) · [Related files](#related-files)

## 1. System topology

```mermaid
flowchart TB
  subgraph Client["Browser"]
    SPA["React 19 SPA<br/>Vite, Redux, Tailwind"]
    Speech["Web Speech API<br/>MediaRecorder fallback"]
  end
  Firebase["Firebase Auth<br/>Google sign-in"]

  subgraph K3s["K3s single node, namespace interviewiq"]
    Caddy["web: Caddy<br/>TLS, zstd/gzip, static SPA<br/>dynamic a backend-headless 8000"]
    Backend["backend: Express API<br/>2 to 4 pods (HPA)"]
    Valkey[("valkey<br/>NetworkPolicy: backend only")]
    OTel["otelcol (optional)"]
  end

  Neon[("Neon PostgreSQL<br/>Prisma")]
  LLM["Gemini / Groq / OpenRouter"]
  Dash0["Dash0 (optional)"]

  SPA -->|"HTTPS"| Caddy
  SPA -.->|"Google ID token"| Firebase
  Speech --- SPA
  Caddy -->|"/api/*, least_conn"| Backend
  Backend -->|"verify ID token"| Firebase
  Backend --> Valkey
  Backend --> Neon
  Backend --> LLM
  Backend -->|"OTLP"| OTel
  OTel --> Dash0
```

| Layer | Implementation |
| --- | --- |
| Frontend | React 19, Vite, React Router, Redux Toolkit, Tailwind CSS 4, Firebase Web SDK. Routes in `client/src/App.jsx`: `/`, `/auth`, `/interview`, `/dashboard`, `/history`, `/profile`, `/settings`, `/referrals`, `/report/:id`, `/admin` plus legal pages. |
| Edge | Caddy serves the built SPA and proxies `/api/*` on the **same origin**, so there is no CORS in the normal path and cookies can be `SameSite=Lax`. |
| API | Express (`server/app.js`) with route groups `/api/auth`, `/api/user`, `/api/interview`, `/api/resume`, `/api/payment`, `/api/admin`, `/api/health`, `/api/csrf-token`. |
| Data | PostgreSQL through Prisma: `User`, `Resume`, `Interview`, `Question`, `Answer`, `CreditTransaction`, `Referral`, `RefreshToken`, `Payment`, `AdminAuditLog` (7 migrations in `server/prisma/migrations`). |
| Shared ephemeral state | Valkey (Redis protocol) for rate-limit counters, admin presence and the resume cache. Never the source of truth. |
| Observability | Pino JSON logs; OpenTelemetry through the collector to Dash0, only when configured. |

## 2. Auth and CSRF

```mermaid
sequenceDiagram
  participant B as Browser
  participant F as Firebase Auth
  participant A as Express API
  participant D as PostgreSQL
  B->>F: Google sign-in popup
  F-->>B: Firebase ID token
  B->>A: GET /api/csrf-token
  A-->>B: CSRF token + CSRF secret cookie
  B->>A: POST /api/auth/google (idToken, x-csrf-token)
  A->>F: Admin SDK verifyIdToken
  A->>D: find or create user (role from ADMIN_EMAILS)
  A-->>B: Set-Cookie token + refreshToken (HttpOnly)
  B->>A: Any /api/* call (cookies + x-csrf-token on mutations)
  A->>A: isAuth verifies the access JWT
  A->>D: isAdmin re-reads role and isActive (admin routes only)
```

- **Identity.** The API trusts only a Firebase ID token verified by the Admin SDK, and requires a verified email. Emails in `ADMIN_EMAILS` receive the `admin` role at sign-in.
- **Sessions.** Access and refresh JWTs are issued as `HttpOnly` cookies (`token`, `refreshToken`); refresh tokens are stored hashed (SHA-256) in `refresh_tokens` and revoked on logout or deactivation. Cookie attributes come from `server/config/cookies.js`.
- **CSRF.** `csurf` runs in cookie mode (`server/middleware/csrf.js`): the secret lives in an `HttpOnly` cookie (`__Host-_csrf` in production) and the client must echo a token from `GET /api/csrf-token` in the `x-csrf-token` header on every mutating request (`client/src/api.js` does this automatically). A forged cross-site request has the cookie but cannot read the token.
- **Admin authorization.** `isAdmin` does not trust the JWT's role claim. It reads `role` and `isActive` from PostgreSQL on every `/api/admin` request, so a demoted or deactivated admin loses access immediately.
- **Rate limits.** `authLimiter` on sign-in POSTs (failed attempts only), `readLimiter` on browsing and session checks, `aiLimiter` on endpoints that call an AI provider, and `sessionLimiter` on account and payment actions; each has its own counters in Valkey when `REDIS_URL` is set.

## 3. Resume pipeline

```mermaid
flowchart LR
  Up["POST /api/interview/resume<br/>or /api/resume/analyze"] --> Multer["multer memoryStorage<br/>5 MB cap"]
  Multer --> Pool["pdfText.js worker pool<br/>PDF_WORKERS, 256 MB heap each,<br/>queue 20, 20 s timeout"]
  Pool --> Hash["SHA-256 of extracted text"]
  Hash --> Cache{"Valkey hit?<br/>24 h TTL"}
  Cache -->|"hit"| Reply["Structured profile"]
  Cache -->|"miss"| LLM["LLM extraction<br/>role, skills, experience, projects"]
  LLM --> Store["Write cache"]
  Store --> Reply
  Reply --> DB[("Neon via Prisma<br/>resumes, profile")]
```

1. **Upload.** `multer` keeps the file in memory (5 MB limit; Caddy rejects bodies above 6 MB earlier). Nothing is written to disk.
2. **Parse off the event loop.** `server/services/pdfText.js` runs `pdfjs-dist` in `worker_threads`. Each worker has a 256 MB old-generation heap cap. The queue is bounded at 20 waiting parses with a 20-second timeout, so an upload burst cannot exhaust memory or stall other requests.
3. **Cache.** The extracted text is hashed with SHA-256 and the structured result is stored in Valkey as `resume:v1:<digest>` with a 24-hour TTL (`server/services/resumeCache.js`). Identical resumes skip the LLM call.
4. **Extract and persist.** On a miss the text goes to the LLM pool, the result is cached, and the user's resume and saved profile are written to PostgreSQL.

## 4. Live interview and multi-LLM failover

```mermaid
flowchart TB
  Mic["Browser SpeechRecognition<br/>live transcript"] --> Submit["POST /api/interview/submit-answer"]
  Rec["MediaRecorder fallback"] --> Transcribe["POST /api/interview/transcribe<br/>Gemini, 5 concurrent max"]
  Transcribe --> Submit
  Typed["Typed answer<br/>max 5000 chars"] --> Submit
  Submit --> Sem{"AI semaphore<br/>MAX_AI_CONCURRENT 25"}
  Sem -->|"full"| Busy["503 + Retry-After: 5"]
  Sem -->|"slot free"| Order["Order providers<br/>healthy first, rotating"]
  Order --> P1["Gemini<br/>+ fallback models"]
  Order --> P2["Groq"]
  Order --> P3["OpenRouter"]
  P1 & P2 & P3 -->|"429 / 5xx / timeout"| Cool["60 s provider cooldown<br/>fail over to next"]
  P1 & P2 & P3 -->|"ok"| Score["Score, feedback, strengths,<br/>weaknesses, suggestions"]
  Score --> DB[("PostgreSQL<br/>answers, credits")]
```

- **Speech stays in the browser.** The common path uses `SpeechRecognition` and `speechSynthesis` in the client, so voice costs the API nothing. If the browser lacks the API or recognition fails, the client records audio with `MediaRecorder` and uploads it to `/api/interview/transcribe` (Gemini). Typing is always available.
- **Provider selection** (`server/services/openRouter.service.js`). Configured providers (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`) form a pool. Healthy providers are rotated round-robin; a provider that returns a transient error (429/5xx) or times out enters a **60-second cooldown** and is tried last. Within Gemini, `GEMINI_FALLBACK_MODELS` are tried in order. Retries honor a short `Retry-After`, capped so a user request never stalls for long.
- **Admission control.** Two per-process semaphores bound outbound calls: `MAX_AI_CONCURRENT` (default 25) and `MAX_TRANSCRIBE_CONCURRENT` (default 5). When full, the API answers `503` with `Retry-After: 5` immediately instead of building an unbounded queue.
- **Free-tier posture.** Spreading load across three providers' free quotas is what keeps typical usage at zero API cost; quotas belong to the providers and can change.

## 5. K3s edge and zero-downtime rollouts

```mermaid
flowchart LR
  User["Browser"] --> Caddy["Caddy (web)<br/>LoadBalancer 80/443"]
  Caddy -->|"dynamic a backend-headless 8000<br/>refresh 5s, least_conn"| H["backend-headless<br/>clusterIP: None"]
  H --> B1["backend pod"]
  H --> B2["backend pod"]
  H -.-> B3["pods 3 and 4<br/>when HPA scales"]
  HPA["HPA 2 to 4<br/>70% CPU of 250m"] -.-> B1
  PDB["PDB<br/>minAvailable 1"] -.-> B2
  B1 & B2 & B3 --> V[("valkey:6379")]
  NP["NetworkPolicy<br/>only app=backend may connect"] -.-> V
```

- **Discovery.** The `backend-headless` Service has no virtual IP, so DNS returns one A record per **ready** pod. Caddy's `dynamic a backend-headless 8000` re-resolves every 5 seconds and balances with `least_conn`. A pod that fails readiness drops out of DNS and stops receiving traffic.
- **Health.** Caddy also probes `/api/health` every 10 s (5 s timeout) and ejects a replica after 2 failures within 30 s. Kubernetes uses the same endpoint for the startup probe (up to 150 s, for migrations and a sleeping Neon database) and readiness probe; liveness is only a TCP check so a database outage removes pods from service without restarting them.
- **Rolling update.** `strategy: RollingUpdate`, `maxSurge: 1`, `maxUnavailable: 0`: a new pod must become ready before an old one is removed. On termination `preStop: sleep 10` keeps the pod serving while Caddy's DNS refresh drops it, then SIGTERM triggers a 10-second graceful shutdown inside a 30-second grace period.
- **Scaling.** `hpa.yaml` scales the backend 2 to 4 pods at 70% average CPU of the 250m request (30 s scale-up window, 5-minute scale-down window because AI traffic is bursty). Limits per pod: 800m CPU, 2 GiB memory. `PDF_WORKERS=1` per pod and `--max-old-space-size=2048` keep two pods inside a two-core, 12 GB node.
- **Disruption and isolation.** `pdb.yaml` (`minAvailable: 1`) lets a node drain evict one backend pod at a time. `networkpolicy.yaml` allows ingress to Valkey (port 6379, no password) only from pods labeled `app: backend`.
- **Delivery.** `.github/workflows/deploy.yml`: tests, client build, Compose validation and `kubeconform` run on every PR. On `main` it builds `linux/arm64` images (QEMU on the GitHub runner) and pushes them to GHCR; the deploy job SSHes to the VPS, applies `k8s/`, sets the new image tags and waits for both rollouts, running `kubectl rollout undo` if either fails. The VPS only pulls images; it does not build them.
- **Single-node caveat.** HPA adds pods within one node's resources. This design gives rolling-update and drain safety, not node or zone redundancy.

## 6. Admin presence and analytics

Signed-in clients post an activity state (`in_interview`, `setting_up`, `editing_profile`, `viewing_report`, `browsing`, `idle`) to `POST /api/user/activity`. `presence.service.js` keeps each entry in process memory and, when Valkey is available, also in Valkey with a 120-second TTL so every API replica sees every user. An entry counts as online for 60 seconds and idle until 120 seconds, then disappears. The admin dashboard polls `/api/admin/overview` every 15 seconds while the tab is visible and shows rolling 24-hour, 7-day and 30-day interview activity. Credit adjustments and account changes are recorded in `AdminAuditLog`.

## 7. Engineering trade-offs

| Decision | Why chosen | Alternative rejected | Trade-off |
| --- | --- | --- | --- |
| Browser speech recognition and TTS, with `MediaRecorder` plus Gemini as fallback | Voice costs the server nothing and latency is live; transcripts appear while the candidate speaks | Server-side Whisper (or any self-hosted STT) | Support and accuracy vary by browser; the fallback adds an upload path and a Gemini dependency; microphone use needs HTTPS |
| K3s with `--disable traefik`, Caddy as the edge | Caddy gives automatic TLS, compression and the `dynamic a` upstream in one small config; one component owns ports 80/443 | Default Traefik ingress plus cert-manager | Fewer moving parts, but no generic Ingress API: edge behavior is Caddy-specific |
| Headless Service plus Caddy `dynamic a` | Caddy sees individual ready pods, so `least_conn` and passive ejection work per pod and rollouts drain cleanly | A normal ClusterIP Service | kube-proxy would hide pods behind one VIP and balance per connection; the cost is relying on DNS refresh timing (hence the 5 s refresh and 10 s `preStop`) |
| Valkey for shared state | Rate limits, presence and the resume cache must be shared by 2 to 4 replicas; Valkey is Redis-compatible and light (200 MB max, `volatile-lru`, no persistence) | Process-local memory; or putting this state in PostgreSQL | State is ephemeral: an outage or restart loses counters, presence and cache (all recoverable) |
| `PDF_WORKERS=1` per pod, 256 MB worker heap, queue of 20 | Parsing is CPU-heavy; one worker per pod keeps a 2-core node from oversubscribing while HPA adds pods under load | Parsing on the request thread, or a larger pool per pod | Lower parse parallelism per pod; excess uploads are rejected with `503` rather than queued |
| Multi-provider LLM failover with semaphores | Survives provider outages and free-tier rate limits; bounded concurrency keeps latency predictable | A single paid provider, or an unbounded request queue | Output varies slightly by model; the API sheds load (`503`) before it slows everyone down |
| Same-origin SPA and API behind Caddy | No CORS in the normal path, `SameSite=Lax` cookies, CSRF stays simple | Separate API domain with cross-site cookies | Frontend and API are deployed together; the Vercel deployment path needs extra origin handling |
| Cookie-held `csurf` secret plus header token | Stateless on the server, works across replicas | Server-side CSRF sessions | The `csurf` package is archived upstream; the code is small, covered by tests, and isolated in one middleware |

## 8. Failure modes and graceful degradation

| Event | What happens | User impact |
| --- | --- | --- |
| **Valkey is down or unreachable** | The Redis client fails commands immediately (`disableOfflineQueue`). The resume cache logs a warning and treats reads as misses; analysis continues through the LLM. Presence keeps working from each pod's memory (admins may see a partial view). Rate limiters pass requests through (`passOnStoreError`). | Slower repeat resume analysis; rate limits are **not enforced** until Valkey returns. No errors shown to candidates. |
| **No `REDIS_URL` configured** | Rate limits and presence use process memory; resumes are not cached. | Fine for one replica; limits and presence are per pod with several. |
| **An LLM provider returns 429, 5xx or times out** | That provider enters a 60-second cooldown and the request fails over to the next configured provider (Gemini also tries fallback models). Short `Retry-After` values are honored within a cap. | Slightly slower answer; usually invisible. If every provider fails, the request returns an error. |
| **AI semaphore is saturated** (`MAX_AI_CONCURRENT`, `MAX_TRANSCRIBE_CONCURRENT`) | Immediate `503` with `Retry-After: 5`; nothing is queued. | The client can retry in a few seconds. |
| **PDF queue is full, or the PDF is unreadable** | Full queue: `503` "Server is busy". Invalid, encrypted or timed-out PDF: `422`. | Clear message to retry or upload another file. |
| **PostgreSQL is unreachable** | `/api/health` returns `503`; readiness fails so pods leave the Service. Liveness is a TCP check, so pods are **not** restarted. Caddy ejects replicas that fail health checks. | Requests fail until the database returns; recovery needs no restarts. |
| **A backend pod restarts, or a rollout runs** | `maxUnavailable: 0` and readiness gating keep at least the old pods serving; `preStop` plus graceful shutdown drain in-flight requests; the PDB limits voluntary evictions to one pod. Caddy retries failed `GET`/`HEAD` requests on another pod for up to 5 s. | Reads are seamless. A `POST` is never retried automatically (it could repeat a resume upload or answer submission), so a request caught mid-termination can fail and must be resubmitted. |
| **A rollout fails to become ready** | CI waits up to 120 s per Deployment, then runs `kubectl rollout undo` for backend and web. | The previous version keeps serving. |
| **Observability backend is unavailable** | Telemetry is optional and batched through a memory-limited collector. | None for users; telemetry is dropped. |
| **Node loss** | Single-node cluster: not tolerated. | Outage until the node returns. |

## Related files

- [`client/Caddyfile`](./client/Caddyfile): edge proxy, `dynamic a`, health and retry policy, caching
- [`k8s/`](./k8s): [`backend.yaml`](./k8s/backend.yaml), [`web-caddy.yaml`](./k8s/web-caddy.yaml), [`valkey.yaml`](./k8s/valkey.yaml), [`hpa.yaml`](./k8s/hpa.yaml), [`pdb.yaml`](./k8s/pdb.yaml), [`networkpolicy.yaml`](./k8s/networkpolicy.yaml), [`configmap.yaml`](./k8s/configmap.yaml), [`otelcol.yaml`](./k8s/otelcol.yaml)
- [`docker-compose.yml`](./docker-compose.yml): host deployment with two API replicas
- [`otelcol.yaml`](./otelcol.yaml): collector pipelines (OTLP and host metrics to Dash0)
- [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml): CI, `linux/arm64` image build, K3s rollout
- [`server/services/openRouter.service.js`](./server/services/openRouter.service.js): provider pool, cooldown, semaphores
- [`server/services/pdfText.js`](./server/services/pdfText.js): PDF worker pool
- [`server/services/resumeCache.js`](./server/services/resumeCache.js): Valkey resume cache
- [`server/services/presence.service.js`](./server/services/presence.service.js): admin presence
- [`server/middleware/csrf.js`](./server/middleware/csrf.js), [`isAuth.js`](./server/middleware/isAuth.js), [`isAdmin.js`](./server/middleware/isAdmin.js): request protection
- [`server/prisma/schema.prisma`](./server/prisma/schema.prisma): data model

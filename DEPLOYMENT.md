# Deployment Guide — InterviewIQ.AI

Production deployment uses **Docker Compose** and **Caddy** as the public edge.

> Single-node **K3s** is the other supported target: see [`k8s/README.md`](k8s/README.md)
> (install with `--disable traefik`, create `interviewiq-secrets`, `kubectl apply -f k8s/`).
> The CI workflow deploys to K3s. Compose stays the way to run locally.

```
Internet
   │  HTTPS :443 / HTTP :80
   ▼
┌─────────────────────────────────────────────┐
│ web (Caddy)                                 │
│  • automatic TLS (Let's Encrypt)            │
│  • serves the React build from /srv        │
│  • proxies /api/* -> backend:8000          │
└──────────────────┬──────────────────────────┘
                   │ private Docker network
                   ▼
┌─────────────────────────────────────────────┐
│ backend (Express + Prisma)                  │
│  • runs prisma migrate deploy on startup    │
│  • no public port                           │
└──────────────────┬──────────────────────────┘
                   │ TLS
                   ▼
        Neon Serverless PostgreSQL
```

Caddy and the API share one origin, so there is no CORS between the SPA and the
API, and auth cookies can use `SameSite=Lax; Secure; HttpOnly`.

---

## 1. Prerequisites

On the server:

- A Linux host with Docker Engine 24+ and the Docker Compose plugin
  (`docker compose version`).
- Ports **80** and **443** reachable from the internet (Caddy needs them for
  automatic HTTPS).
- A DNS `A` record (and `AAAA` if using IPv6) pointing your domain at the server.
- Git, or another way to get the repository onto the server.

External services:

| Service | What you need |
|---|---|
| [Neon](https://neon.com/) | PostgreSQL project. Copy the **pooled** URL into `DATABASE_URL` and the **direct** URL into `DIRECT_URL`. Both must include `sslmode=require`. The pooled host is the one with `-pooler` in its name; add `connection_limit=10&connect_timeout=15&pool_timeout=15` to it for the two API replicas. Keep `DIRECT_URL` on the unpooled host (migrations need it). |
| [Firebase](https://console.firebase.google.com/) | Google sign-in enabled, a **service account** (Admin SDK) for the backend, and a **web app** config for the frontend. |
| AI providers | Configure at least one of Gemini (`GEMINI_API_KEY`), Groq (`GROQ_API_KEY`), or OpenRouter (`OPENROUTER_API_KEY`). Gemini is required for audio transcription. |

---

## 2. Configure the environment

```bash
git clone <your-repo-url> ai-mock-interview-system
cd ai-mock-interview-system
cp .env.example .env
chmod 600 .env
```

Edit `.env`. The important values:

```env
# --- Public origin (no trailing slash) ---
PUBLIC_URL=https://interview.example.com
SITE_ADDRESS=interview.example.com
HTTP_PORT=80
HTTPS_PORT=443

# --- Neon PostgreSQL ---
DATABASE_URL=postgresql://USER:PASSWORD@HOST-pooler/DBNAME?sslmode=require&connection_limit=10&connect_timeout=15&pool_timeout=15
DIRECT_URL=postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require

# --- Secrets (32+ chars in production) ---
JWT_ACCESS_SECRET=<openssl rand -hex 32>
JWT_REFRESH_SECRET=<openssl rand -hex 32>

# --- AI providers: configure at least one ---
GEMINI_API_KEY=...
GROQ_API_KEY=...
OPENROUTER_API_KEY=...

# --- Firebase Admin SDK ---
FIREBASE_PROJECT_ID=...
FIREBASE_CLIENT_EMAIL=...
FIREBASE_PRIVATE_KEY="<paste-private-key-with-literal-\n-escapes>"

# --- Firebase web app (baked into the frontend at build time) ---
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

Notes:

- `PUBLIC_URL` is used for **both** the browser's API base URL
  (`VITE_SERVER_URL`) and the backend's CORS allow-list (`CLIENT_URL`).
- `SITE_ADDRESS` is the **bare domain** (no `https://`). Caddy turns on automatic
  HTTPS for it. Use `:80` only for local testing.
- Keep `FIREBASE_PRIVATE_KEY` wrapped in double quotes with literal `\n`
  sequences. The server converts them to real newlines at runtime.
- `VITE_*` values are inlined into the JavaScript bundle at **build** time.
  Changing any of them requires `docker compose build web` (or `up --build`).
- Never commit `.env`.

---

## 3. Firebase and DNS

1. **DNS:** create an `A` record for `interview.example.com` pointing to the
   server's public IP. Wait for propagation:

   ```bash
   dig +short interview.example.com
   ```

2. **Firewall:** allow SSH (22), HTTP (80), and HTTPS (443). Do **not** expose
   the backend or the Caddy admin API.

   ```bash
   # Example with ufw
   sudo ufw allow 22/tcp
   sudo ufw allow 80/tcp
   sudo ufw allow 443/tcp
   sudo ufw enable
   ```

3. **Firebase Console → Authentication → Settings → Authorized domains:** add
   `interview.example.com`. Google sign-in popups are rejected on unlisted
   domains.

4. If you use a CDN/proxy in front of Caddy (Cloudflare “orange cloud”), make
   sure it forwards HTTP/HTTPS to the origin. For the first certificate issue,
   DNS-only mode is the simplest option. Alternatively use a Caddy DNS-01
   challenge or a CDN origin certificate.

---

## 4. Build and start

```bash
docker compose up -d --build
```

What happens:

1. The backend image installs production dependencies and generates Prisma
   Client.
2. The frontend image runs `vite build` with your `VITE_*` values and copies the
   static output into a Caddy image.
3. On start, the backend waits for PostgreSQL, runs `prisma migrate deploy`, then
   starts Express.
4. Caddy starts, obtains a certificate for `SITE_ADDRESS`, and begins serving.

Check status:

```bash
docker compose ps
docker compose logs -f web
docker compose logs -f backend
```

Both services should become `healthy`.

Verify the public endpoint:

```bash
curl -fsS https://interview.example.com/api/health
# {"status":"healthy","database":"connected",...}
```

Open `https://interview.example.com` and complete a Google sign-in.

---

## 5. Local testing (plain HTTP)

For a local run without a domain or TLS:

```env
PUBLIC_URL=http://localhost:8080
SITE_ADDRESS=:80
HTTP_PORT=8080
HTTPS_PORT=8443
```

Then:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

- Open `http://localhost:8080`.
- The dev override sets `NODE_ENV=development`, so cookies are not `Secure` and
  login works over plain HTTP.
- The API is also exposed on `127.0.0.1:8000` for debugging.

> Ensure your Firebase web app config is used for the build; the same Firebase
> project works from localhost if `localhost` is an authorized domain (it is by
> default in Firebase).

---

## 6. Deploying updates

```bash
git pull
docker compose up -d --build
docker image prune -f
```

- Rebuilds are required for frontend changes and any `VITE_*` change because
  those values are baked into the bundle.
- Backend-only source changes are rebuilt and the container is recreated.
- Prisma migrations are applied automatically on backend startup.
- Caddy certificates live in the `caddy_data` volume and survive rebuilds.

To run migrations without starting the API:

```bash
docker compose run --rm backend ./node_modules/.bin/prisma migrate deploy
```

### K3s deployment (CI/CD)

On every push to `main`, `.github/workflows/deploy.yml` runs the server and
client tests, validates Compose and `k8s/*.yaml` (kubeconform), builds
`linux/arm64` images, pushes them to GHCR and rolls them out to a single-node
K3s host. Pull requests only run the checks.

One-time setup on the VPS (details in [`k8s/README.md`](k8s/README.md)):

```bash
curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="server --disable traefik --write-kubeconfig-mode 644" sh -
kubectl apply -f k8s/namespace.yaml
kubectl -n interviewiq create secret generic interviewiq-secrets --from-env-file=.env   # credentials only; non-secret settings live in k8s/configmap.yaml
git clone <repo> "$VPS_APP_DIR"
```

`--disable traefik` frees ports 80/443 for Caddy; stop the Compose stack first if
it is running. CI never creates or changes `interviewiq-secrets`.

Repository secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_APP_DIR`, optional
`VPS_PORT`, and the `VITE_*` values baked into the web image (`VITE_SERVER_URL`,
`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`,
`VITE_FIREBASE_APP_ID`).

Each deploy runs `kubectl apply -f k8s/`, then `kubectl set image` for the
`backend` and `web` Deployments with the commit SHA, then waits on
`kubectl rollout status` (120s each). A failed rollout is undone automatically.
The backend scales from 2 to 4 pods at 70% CPU (`hpa.yaml`), keeps at least one
pod during node drains (`pdb.yaml`), and only backend pods can reach Valkey
(`networkpolicy.yaml`). Verify with:

```bash
kubectl get pods,hpa -n interviewiq
kubectl -n interviewiq rollout status deploy/backend deploy/web
curl -fsS https://YOUR_DOMAIN/api/health
```

---

## 7. Operations

### Logs

```bash
docker compose logs -f                 # both services
docker compose logs -f --tail=200 web
docker compose logs -f --tail=200 backend
```

Docker log rotation is configured to 10 MB × 3 files per service. Backend logs
are structured JSON (Pino); Caddy logs go to the container output.

### Restart / stop

```bash
docker compose restart
docker compose down            # keeps caddy_data/caddy_config volumes
docker compose down -v         # DANGER: deletes certificates and Caddy config
```

### Backups

- **Database:** use Neon's point-in-time restore / backups. Take a manual branch
  or dump before applying migrations.
- **Caddy state:** back up the `caddy_data` volume if you want to preserve ACME
  account keys and certificates across host rebuilds.
- **Environment:** keep `.env` in a password manager. It is not in Git.

### Scaling

The production Compose stack is configured for a two-core ARM64 / 12 GB host:

- `valkey` (`valkey/valkey:8-alpine`) holds shared rate-limit, presence, and
  24-hour resume-extraction cache state. Compose sets `REDIS_URL` for the API
  and waits for Valkey's health check before starting the backend replicas.
  Valkey is not published to the host and is intentionally used as ephemeral
  cache/state; PostgreSQL remains the source of truth.
- `backend` runs two replicas with no host port. Caddy uses `least_conn` and
  active `/api/health` checks every 10 seconds (5-second timeout). Each API
  process uses one PDF worker and a 2 GiB Node heap, with a 3 GiB container
  memory limit. The `web`, `valkey`, and optional `otelcol` services are capped
  at 512 MiB, 256 MiB, and 256 MiB respectively.
- Each backend replica opens its own Prisma pool. Use the pooled (`-pooler`)
  host with `connection_limit=10&connect_timeout=15&pool_timeout=15` on
  `DATABASE_URL`, so the two replicas use at most 20 connections and a busy pool
  fails after 15 seconds instead of hanging requests.
- `/api/health` caches its database check for 5 seconds per replica, so probes
  and traffic bursts do not each run a query.
- Rate limits are split by cost, each with its own Valkey counters per user (or
  per client IP when signed out): `readLimiter` (120/min) for browsing, history
  and session checks, `aiLimiter` (20/min) for endpoints that call an AI
  provider, `sessionLimiter` (30/min) for account and payment actions, and
  `authLimiter` (20 failed sign-ins per 15 minutes) for sign-in POSTs.
- Behind Cloudflare (orange cloud) and Caddy, set `TRUST_PROXY_HOPS=2` so Express
  rate-limits each visitor by real client IP. Use `1` with Caddy alone.
- AI text calls are bounded per replica by `MAX_AI_CONCURRENT` (25) and audio
  transcription by `MAX_TRANSCRIBE_CONCURRENT` (5). Saturated calls return 503
  with `Retry-After: 5` instead of queueing.
- Configured Gemini, Groq, and OpenRouter text providers are used in a rotating
  pool. Providers returning 429 or 5xx, or timing out, are cooled down for 60 seconds. Audio
  transcription is Gemini-only. Free-tier models and quotas may change.

Check `docker compose ps` after deployment for two healthy backend replicas.

---

## 8. Troubleshooting

| Symptom | Likely cause / fix |
|---|---|
| Caddy cannot obtain a certificate | DNS does not point at the server, ports 80/443 are blocked, or another web server (host Nginx/Apache) is using port 80. Check `docker compose logs web`. |
| `502 Bad Gateway` on `/api/*` | Backend is unhealthy. `docker compose logs backend`; confirm `DATABASE_URL`/`DIRECT_URL` and that Neon is reachable. |
| Backend exits with `Invalid environment configuration` | A required variable is missing or malformed. The error lists every problem. Check `PUBLIC_URL`, JWT secrets, Gemini, Firebase, `DATABASE_URL`. |
| Backend exits with `DIRECT_URL is not set` | Add the direct (non-pooled) Neon URL to `.env`. Prisma Migrate needs it. |
| Google sign-in popup closes or returns an error | Add the exact public domain to Firebase **Authorized domains**, and make sure `PUBLIC_URL` matches the browser origin. |
| Login works but API calls return 401 | Cookie settings. For same-origin, keep `COOKIE_SAME_SITE=lax`. Check that the site is served over HTTPS in production. |
| `403 Origin not allowed by CORS` | `CLIENT_URL` does not match the browser origin. Compose sets it from `PUBLIC_URL`; use the exact scheme + host + port, no trailing slash. |
| White page after deploy | The frontend was built before `VITE_*` values were set. Re-run `docker compose build web` after fixing `.env`. |
| Password/key errors from Firebase | `FIREBASE_PRIVATE_KEY` lost its `\n` escapes or its surrounding quotes. Keep it exactly as in `.env.example`. |
| Port already allocated | Set `HTTP_PORT`/`HTTPS_PORT` in `.env`, or stop the process using 80/443. In production keep 80/443 so Let's Encrypt works. |

Useful checks:

```bash
docker compose ps
docker compose exec backend node -e "fetch('http://127.0.0.1:8000/api/health').then(async r=>{console.log(r.status, await r.text())})"
docker compose exec web wget -qO- http://127.0.0.1:2019/config/ | head
```

---

## 9. Security checklist

- [ ] `.env` is `chmod 600` and not committed.
- [ ] JWT secrets are random, 32+ characters, and different from each other.
- [ ] Only ports 22/80/443 are open; the backend has no host port in production.
- [ ] HTTPS is active; `http://` redirects to `https://`.
- [ ] Firebase authorized domains contain only real domains.
- [ ] Neon uses `sslmode=require`.
- [ ] Database backups/PITR are enabled.
- [ ] Keep Docker images updated (`docker compose pull` / rebuild regularly).

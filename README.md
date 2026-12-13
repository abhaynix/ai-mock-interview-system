# InterviewIQ.AI — AI Mock Interview System

A full-stack, AI-powered mock interview platform. Candidates upload a resume (or enter details manually); the backend extracts structured data and uses Google Gemini to generate tailored interview questions and feedback.

## Tech Stack

| Layer | Technology (versions from `package.json`) |
|-------|-------------------------------------------|
| Frontend | React `19.2`, Vite `8.0`, React Router `7.14`, Tailwind CSS `4.2` (`@tailwindcss/vite`), Redux Toolkit `2.11` + react-redux `9.2`, Firebase Auth `12.12`, axios `1.15`, sonner `2.0`, motion `12.38` (framer-motion also present), lucide-react `1.8`, react-icons `5.6`, clsx `2.1`, tailwind-merge `3.5` |
| Backend | Node.js + Express `4.22`, Mongoose `7.8` (MongoDB driver bundled), jsonwebtoken `9.0`, cookie-parser `1.4.7`, cors `2.8.6`, helmet `8.2`, dotenv `16.6`, firebase-admin `13.10`, multer `2.2` (resume upload), pdfjs-dist `6.1` (PDF text extraction), uuid `10.0`, axios `1.18` |
| AI | Google Gemini (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`) via the `generateContent` REST API (key: `GEMINI_API_KEY`); 45s timeout and one retry on 429/5xx |
| Database | MongoDB (local or Atlas) via Mongoose |

> Notes: `react-hook-form`, `zod`, and `express-rate-limit` are present in `package.json` but are **not yet wired into application code**. The AI client lives in `server/services/openRouter.service.js` (name is legacy — it calls Gemini, not OpenRouter).

## Prerequisites

- Node.js (LTS recommended; no `engines` constraint is set in either `package.json`).
- A MongoDB instance (local `mongod` or Atlas connection string).
- A Firebase project (for Google Sign-In) and a Google Gemini API key.

This is **not** a monorepo with workspace tooling — `client/` and `server/` are two independent packages. Install and run them separately.

## Setup

### Backend (`/server`)
```bash
cd server
npm install
```
Copy `server/.env.example` to `server/.env` and fill it in:
```env
PORT=8000
MONGODB_URL=mongodb://localhost:27017/ai-mock-interview
JWT_SECRET=your_super_secret_jwt_key
CLIENT_URL=http://localhost:5173        # comma-separated for several origins
GEMINI_API_KEY=your_gemini_api_key

# Firebase Admin SDK
FIREBASE_PROJECT_ID=your-firebase-project-id
FIREBASE_CLIENT_EMAIL=firebase-adminsdk@example.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"
```
> The server **validates its environment on boot** and exits with a list of anything missing or malformed (`MONGODB_URL`, `JWT_SECRET`, `CLIENT_URL`, `GEMINI_API_KEY` and the three Firebase values). In production `JWT_SECRET` must also be 32+ characters and not a placeholder. Keep `FIREBASE_PRIVATE_KEY` in double quotes with literal `\n` sequences. `PORT` defaults to `8000` to match the client's default `VITE_SERVER_URL`.

```bash
npm run dev      # nodemon
```

### Frontend (`/client`)
```bash
cd client
npm install
```
Create `client/.env` (Firebase web config):
```env
VITE_FIREBASE_API_KEY=your_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project_id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project_id.appspot.com
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
# API base URL. Optional in dev (defaults to http://localhost:8000),
# REQUIRED for production builds (VITE_API_URL is accepted as an alias).
# VITE_SERVER_URL=http://localhost:8000
```
```bash
npm run dev       # vite (port 5173)
```

## Docker (production-style)

```bash
cp .env.example .env        # fill in secrets, Firebase values and VITE_SERVER_URL
docker compose up -d --build
```

### Choosing the address (`SITE_ADDRESS`)

`SITE_ADDRESS` tells Caddy what to serve:

| Where | `SITE_ADDRESS` | `VITE_SERVER_URL` | `CLIENT_URL` |
|-------|----------------|-------------------|--------------|
| Local | `:80` (default) | `http://localhost` | `http://localhost` |
| Production | `yourdomain.com` | `https://yourdomain.com` | `https://yourdomain.com` |

A domain turns on automatic HTTPS (Let's Encrypt); `:80` is plain HTTP.

### Production with HTTPS

Point the domain's DNS at the server, open ports 80 and 443, then set in `.env`:

```env
SITE_ADDRESS=yourdomain.com
VITE_SERVER_URL=https://yourdomain.com
CLIENT_URL=https://yourdomain.com
COOKIE_SAME_SITE=lax
```

Run `docker compose up -d --build`. Caddy gets and renews the certificate; it is kept in the `caddy_data` volume. Add the domain to Firebase Authentication's authorized domains, or Google sign-in fails.

Caddy needs ports 80 and 443 for itself. It will not start next to another proxy that holds them (Traefik, Dokploy, Nginx).

| Service | What it is | Host port |
|---------|-----------|-----------|
| `frontend` | Caddy: serves the Vite build (SPA fallback) and proxies `/api/*` to the backend | `FRONTEND_PORT` (80) and 443 |
| `backend` | Express API, `NODE_ENV=production`, healthcheck on `/api/health` | `127.0.0.1:BACKEND_PORT` (8000) |
| `mongo` | `mongo:7` with root credentials from `.env`, data in the `mongo_data` volume | **not published** |

- **AI timeout:** `AI_TIMEOUT_MS` is the per-attempt timeout for Gemini calls (default `45000`). `25000` is recommended for large resume extractions. Calls retry up to twice on `429`/`5xx`.
- `VITE_*` values are baked into the bundle at **build** time; change them and re-run `docker compose build frontend`. The image build fails if the required ones are missing.
- The app and API share one origin. Locally, open `http://localhost` with `VITE_SERVER_URL` and `CLIENT_URL` both set to `http://localhost`.
- Startup is health-gated: backend waits for a healthy MongoDB, frontend waits for a healthy backend. Services use `restart: unless-stopped`, and `docker stop` triggers a graceful shutdown.
- Auth cookies are `Secure` in production. Browsers accept them on `http://localhost`, but not on plain HTTP from another host, so production needs HTTPS (also required for voice input). With one origin, set `COOKIE_SAME_SITE=lax`.
- For local development with Compass or `mongosh` on the host: `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build` (publishes MongoDB on `127.0.0.1:27017` and runs the API with `NODE_ENV=development`).

## Scripts

| Package | Command | Purpose |
|---------|---------|---------|
| server | `npm run dev` | nodemon dev server |
| server | `npm start` | production start (`node server.js`) |
| server | `npm test` | Jest (`--experimental-vm-modules`, `--force-exit`) |
| server | `npm run test:authcat` | targets `__tests__/authcat-validation.test.js` (file not present yet) |
| client | `npm run dev` | vite dev server |
| client | `npm run build` | production build |
| client | `npm run lint` | ESLint (flat config) |
| client | `npm run preview` | preview built output |

> **Testing:** `cd server && npm test` runs the Jest suites. Some suites start an in-memory MongoDB (`mongodb-memory-server`), which downloads a `mongod` binary on first run, so they need internet access. `npm run test:authcat` points at a file that does not exist yet.

## API

Base URL: `http://localhost:8000` (path prefix `/api`). Auth: JWT in the `token` HttpOnly cookie (set by `/api/auth/google`).

| Method | Path | Auth | Notes |
|--------|------|------|-------|
| POST | `/api/auth/google` | public | Verifies Firebase ID token, issues 7-day `access` JWT cookie, upserts user |
| POST | `/api/auth/logout` | optional | Clears `token` cookie |
| GET  | `/api/auth/me` | required | Current user |
| GET  | `/api/user/current-user` | required | Current user (used by client bootstrap) |
| POST | `/api/interview/resume` | required | Multipart `resume` PDF → analysis (same handler as below) |
| GET  | `/api/health` | public | `200 {status:"healthy"}` while MongoDB is connected, `503 {status:"unhealthy"}` otherwise (used by Docker healthchecks) |
| POST | `/api/resume/analyze` | required | Multipart `resume` PDF → text extraction + Gemini → `{role, experience, skills, projects, resumeText}` |
| POST | `/api/interview/generate-question` | required | Body `{role, experience, mode, resumeText, skills, projects}` → 5 questions, deducts 50 credits |
| POST | `/api/interview/submit-answer` | required | Body `{interviewId, questionIndex, answer, timeTaken}` → score/feedback |
| GET  | `/api/interview/finish` | required | Finalize interview |

> `analyzeResume` is mounted at **both** `/api/interview/resume` and `/api/resume/analyze` (identical behavior).

## Core Features (verified in code)

- **Google Sign-In** — Firebase Admin verifies the ID token; backend issues a stateless JWT cookie.
- **Resume analysis** — PDF uploaded server-side, text extracted with `pdfjs-dist`, then sent to Gemini to extract role / experience / skills / projects.
- **AI interview generation** — Gemini produces 5 mode-specific questions; each generation costs 50 credits (users start with 100).
- **Interview session & answers** — candidates answer; backend scores and gives feedback per question.
- **Results & report** — final performance report rendered in-step (Step 3) of the interview flow.
- **Credits** — tracked on the `User` model, deducted per generated interview.

Not yet implemented (do not document as features): Dashboard, History, and Profile pages; refresh-token rotation; rate limiting.

## Folder Structure

```
ai-mock-interview-system/
├── client/                      # React frontend
│   └── src/
│       ├── components/          # AuthModel, NavBar, Footer, Step1SetUp, Step2Interview, Step3Report
│       ├── pages/               # Home, Auth, InterviewPage, InterviewReport (unused)
│       ├── redux/               # store.js, userSlice.js
│       ├── utils/               # firebase.js
│       ├── App.jsx
│       └── main.jsx             # Redux <Provider> + <BrowserRouter>
├── server/                      # Express backend
│   ├── config/                  # env validation (loadEnv/env), logger, cors, cookies, shutdown, connectDB, token
│   ├── controllers/             # auth, user, interview
│   ├── middleware/              # isAuth.js (JWT), multer.js (upload)
│   ├── models/                  # user.model.js, interview.model.js
│   ├── routers/                 # auth, user, interview, resume
│   ├── services/                # openRouter.service.js (Gemini client)
│   ├── app.js                   # Express app factory (middleware, routes, 404/error handlers)
│   └── server.js                # boot + graceful shutdown
├── docker-compose.yml           # production stack (mongo, backend, frontend/Caddy)
├── docker-compose.dev.yml       # dev override (MongoDB on 127.0.0.1:27017)
└── README.md
```

## Known Constraints

- **Gemini quotas:** free-tier limits differ sharply per model and are easy to exhaust; on 429/5xx the server retries once, then returns a 429/502 to the client. Each interview triggers 1–2 Gemini calls.
- The `token` cookie is a single 7-day `access` token; there is currently no refresh flow.

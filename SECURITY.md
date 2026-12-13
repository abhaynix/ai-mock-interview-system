# Security Policy

## Supported Versions

InterviewIQ.AI is under continuous development and does not publish tagged
releases or maintain long-term-support branches. Security fixes are made on the
default branch and ship with the next deployment.

| Version                        | Supported          |
| ------------------------------ | ------------------ |
| `main` (latest commit)         | :white_check_mark: |
| Older commits, forks, branches | :x:                |

If you run your own deployment, keep it up to date with `main` and rebuild your
Docker images regularly to pick up base-image and dependency fixes.

## Reporting a Vulnerability

**Please do not open a public issue, pull request or discussion for a security
problem.**

Report it privately through GitHub:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability**
   (<https://github.com/abhaynix/ai-mock-interview-system/security/advisories/new>).
3. Describe the issue: what is affected, the steps or a proof of concept to
   reproduce it, and the impact you expect. Include the commit you tested.

Only the maintainers can see the report.

### What to expect

This is a small, maintainer-run project, so these are targets rather than
guarantees:

- **Acknowledgement** within 5 business days.
- **Assessment** (valid / not valid / need more information) within 10 business
  days of acknowledgement, and a progress update at least every 14 days after.
- **Accepted reports** are fixed on `main` as quickly as the severity warrants,
  and published as a GitHub security advisory once a fix is available. You will
  be credited unless you prefer to stay anonymous.
- **Declined reports** get an explanation of why the behaviour is not
  considered a vulnerability.

Please give us reasonable time to fix an issue before disclosing it publicly.

## Scope

In scope: this repository's code and its documented Docker deployment: the API
(`server/`), the web app (`client/`), authentication and session handling,
authorization of interview data, file upload handling, and secrets handling.

Out of scope: vulnerabilities in third-party services we depend on (Google
Firebase, Google Gemini, MongoDB) — report those to the vendor — plus denial of
service through sheer traffic volume, social engineering, and findings that
require a physically compromised device or an already-compromised account.

## Deploying Securely

If you host this application yourself:

- Generate a unique `JWT_SECRET` (`openssl rand -hex 32`). The server refuses to
  start in production with a short or placeholder secret.
- Never commit `.env` files, Firebase service-account keys or API keys. Rotate
  any secret that has been exposed.
- Serve both the frontend and the API over HTTPS in production. Auth cookies are
  `HttpOnly`, and `Secure` + `SameSite=None` in production (set
  `COOKIE_SAME_SITE=lax` if the app and API share a site). Browsers also only
  allow voice input on HTTPS pages.
- Set `CLIENT_URL` to the exact origin(s) of your frontend; CORS only allows
  those.
- Do not publish MongoDB's port (the default `docker-compose.yml` does not) and
  use a strong `MONGO_INITDB_ROOT_PASSWORD`.

# Moving from Neon to self-hosted PostgreSQL 16

## Read this first

- **Production runs on K3s.** The `postgres` service here belongs to the Compose
  stack (`docker-compose.yml`), and K3s pods cannot resolve or reach it. Before
  cutting over, either run production from Compose (also disable the `deploy` job
  in `.github/workflows/deploy.yml`, and free ports 80/443) or add PostgreSQL to
  `k8s/`. Merging these changes alone does not move any data.
- **Neon runs PostgreSQL 18; the target is 16.** A downgrade is not an officially
  supported path. `pg_dump` 16 refuses an 18 server and `pg_restore` 16 cannot
  read an 18 archive, so the commands below use the 18 client tools and load plain
  SQL into 16. Check Neon with `SHOW server_version;` before you start.
- **Tables live in the `app` schema**, so `DATABASE_URL` needs `?schema=app`.
  With `public`, the app would see none of the existing data.
- **Dump only `app`** (`-n app`). Anything else in the Neon database is not
  InterviewIQ's. Check what else is there before deleting the Neon project.
- `pg_dump` and `psql` reject Prisma's URL parameters (`schema`,
  `connection_limit`, `pool_timeout`). Leave them off `NEON_DATABASE_URL`.

## Cutover (Compose)

Run from the repository root on the VPS, in `bash`. If Dokploy started the stack,
first `export COMPOSE_PROJECT_NAME=<its project name>` (see `docker compose ls`).

```bash
set -o pipefail
umask 077
# Direct host (no "-pooler"), no Prisma parameters. Do not commit or log it.
read -rsp 'Neon direct URL: ' NEON_DATABASE_URL; export NEON_DATABASE_URL; echo
```

1. In `.env`, set `POSTGRES_USER`, `POSTGRES_PASSWORD` (`openssl rand -hex 32`)
   and `POSTGRES_DB`. Keep `DATABASE_URL` on Neon for now.
2. Start the database: `docker compose up -d --wait postgres`
3. **Freeze writes.** Stop every API instance that uses Neon (all platforms):
   `docker compose stop backend` (K3s: `kubectl -n interviewiq scale deploy/backend --replicas=0`).
   This is downtime. Do not merge or deploy during the window.
4. Dump:

   ```bash
   docker run --rm -e NEON_DATABASE_URL -v "$PWD:/backup" postgres:18-alpine \
     sh -c 'pg_dump --no-owner --no-acl -n app -Fc "$NEON_DATABASE_URL" -f /backup/interviewiq_neon.dump'
   ```

5. Restore (one transaction: it applies completely or not at all). The `sed` drops
   the one setting PostgreSQL 16 does not know:

   ```bash
   docker run --rm -v "$PWD:/backup:ro" postgres:18-alpine \
       pg_restore --no-owner --no-acl --clean --if-exists -f - /backup/interviewiq_neon.dump \
     | sed '1,/^SET transaction_timeout = 0;$/{/^SET transaction_timeout = 0;$/d;}' \
     | docker compose exec -T postgres sh -c \
         'psql -v ON_ERROR_STOP=1 --single-transaction -q -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
   ```

6. Compare row counts and the credit total. Every line must match:

   ```bash
   cat > /tmp/counts.sql <<'SQL'
   SELECT 'users', count(*) FROM app.users UNION ALL
   SELECT 'credits_total', sum(credits) FROM app.users UNION ALL
   SELECT 'interviews', count(*) FROM app.interviews UNION ALL
   SELECT 'questions', count(*) FROM app.questions UNION ALL
   SELECT 'answers', count(*) FROM app.answers UNION ALL
   SELECT 'resumes', count(*) FROM app.resumes UNION ALL
   SELECT 'payments', count(*) FROM app.payments UNION ALL
   SELECT 'payment_events', count(*) FROM app.payment_events UNION ALL
   SELECT 'credit_transactions', count(*) FROM app.credit_transactions UNION ALL
   SELECT 'referrals', count(*) FROM app.referrals UNION ALL
   SELECT 'refresh_tokens', count(*) FROM app.refresh_tokens UNION ALL
   SELECT 'admin_audit_logs', count(*) FROM app.admin_audit_logs UNION ALL
   SELECT 'migrations', count(*) FROM app._prisma_migrations;
   SQL
   docker run --rm -i -e NEON_DATABASE_URL postgres:18-alpine \
     sh -c 'psql -At "$NEON_DATABASE_URL"' < /tmp/counts.sql > /tmp/neon.txt
   docker compose exec -T postgres sh -c \
     'psql -At -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < /tmp/counts.sql > /tmp/new.txt
   diff /tmp/neon.txt /tmp/new.txt && echo MATCH
   ```

7. Point the app at the new database. In `.env`, save the old values somewhere
   safe, set `DATABASE_URL` as shown in `.env.example`, and delete `DIRECT_URL`.
8. Check migrations, then start:

   ```bash
   docker compose build backend
   docker compose run --rm --no-deps backend ./node_modules/.bin/prisma migrate status
   # Only if it lists pending migrations:
   docker compose run --rm --no-deps backend ./node_modules/.bin/prisma migrate deploy
   docker compose up -d
   ```

9. Smoke test: `/api/health`, sign in, open an old report, check the credit
   balance. In the Razorpay dashboard, check for webhooks that failed during the
   freeze and have not been redelivered.
10. Delete `interviewiq_neon.dump` once the first off-site backup has been
    restored successfully. It holds personal data.

## Rollback

Keep Neon untouched for at least 7 days.

1. `docker compose stop backend`
2. Restore the old `DATABASE_URL` (and `DIRECT_URL`) in `.env`. It must still
   contain `schema=app`.
3. `docker compose up -d backend`

Anything written after cutover exists only in the new database. Before rolling
back, take a backup and reconcile new users, payments and credit transactions.

## Nightly backups

1. Install `rclone` and run `rclone config` to add an R2 or B2 remote. Use a
   private bucket and a token limited to it. An `rclone crypt` remote on top
   encrypts the dumps.
2. Test once: `BACKUP_REMOTE=r2:interviewiq-backups ./scripts/backup-postgres.sh`
3. Add to `crontab -e` (adjust the path; 02:30 server time). The user needs
   Docker access:

   ```cron
   30 2 * * * BACKUP_REMOTE=r2:interviewiq-backups /opt/ai-mock-interview-system/scripts/backup-postgres.sh >> "$HOME/interviewiq-backup.log" 2>&1
   ```

Cron does not alert on failure: check the log, or add a dead-man's-switch ping.

## Monthly restore test

A backup counts only once it has been restored. On the first of each month:

```bash
rclone lsf r2:interviewiq-backups | sort | tail -1   # newest file
rclone copy r2:interviewiq-backups/<that file> /tmp/restore-test/
docker compose exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" restore_test'
docker compose exec -T postgres sh -c \
  'pg_restore --no-owner --no-acl --exit-on-error -U "$POSTGRES_USER" -d restore_test' \
  < /tmp/restore-test/<that file>
docker compose exec -T postgres sh -c \
  'psql -U "$POSTGRES_USER" -d restore_test -c "SELECT count(*), sum(credits) FROM app.users"'
docker compose exec -T postgres sh -c 'dropdb -U "$POSTGRES_USER" restore_test'
rm -rf /tmp/restore-test
```

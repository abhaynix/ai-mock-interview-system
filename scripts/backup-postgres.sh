#!/usr/bin/env bash
# Nightly PostgreSQL backup: dump, verify, upload to R2/B2 with rclone, prune.
#
#   BACKUP_REMOTE=r2:interviewiq-backups ./scripts/backup-postgres.sh
#
# Optional: BACKUP_DIR, LOCAL_DAYS (7), REMOTE_DAYS (30), COMPOSE_PROJECT_NAME
# (needed if your platform, e.g. Dokploy, started the stack under another name).
set -euo pipefail
umask 077

remote="${BACKUP_REMOTE:?Set BACKUP_REMOTE, e.g. r2:interviewiq-backups}"
dir="${BACKUP_DIR:-$HOME/backups/interviewiq}"
cd "$(dirname "$0")/.."
mkdir -p "$dir"

file="$dir/interviewiq_$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$file.partial"' EXIT

docker compose exec -T postgres sh -c \
  'pg_dump --no-owner --no-acl -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$file.partial"
# A truncated or empty archive has no readable table of contents.
docker compose exec -T postgres pg_restore --list < "$file.partial" > /dev/null
mv "$file.partial" "$file"

rclone copy "$file" "$remote"
find "$dir" -name 'interviewiq_*.dump' -mtime "+${LOCAL_DAYS:-7}" -delete
rclone delete "$remote" --include 'interviewiq_*.dump' --min-age "${REMOTE_DAYS:-30}d"
echo "Backup OK: $(basename "$file") ($(du -h "$file" | cut -f1)) -> $remote"

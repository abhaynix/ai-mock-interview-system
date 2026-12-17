#!/usr/bin/env bash
# Push GitHub Actions secrets required by .github/workflows/deploy.yml
# from an env file (default: .env) using the GitHub CLI (`gh`).
#
# Usage:
#   bash k8s/push-github-secrets.sh [ENV_FILE] [--dry-run]
#
# Only the secrets referenced by .github/workflows/deploy.yml are pushed,
# and empty values are skipped so existing GitHub secrets are not wiped.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

ENV_FILE="$REPO_ROOT/.env"
DRY_RUN=false

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    -h|--help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) ENV_FILE="$arg" ;;
  esac
done

[ -f "$ENV_FILE" ] || { echo "Error: env file not found: $ENV_FILE" >&2; exit 1; }
command -v gh >/dev/null 2>&1 || { echo "Error: GitHub CLI (gh) is not installed." >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Error: gh is not authenticated. Run 'gh auth login'." >&2; exit 1; }

# Secrets consumed by .github/workflows/deploy.yml
REQUIRED_SECRETS=(
  VITE_SERVER_URL
  VITE_FIREBASE_API_KEY
  VITE_FIREBASE_AUTH_DOMAIN
  VITE_FIREBASE_PROJECT_ID
  VITE_FIREBASE_STORAGE_BUCKET
  VITE_FIREBASE_MESSAGING_SENDER_ID
  VITE_FIREBASE_APP_ID
  VITE_BRAND_NAME
  VITE_SUPPORT_EMAIL
  VPS_HOST
  VPS_USER
  VPS_SSH_KEY
  VPS_APP_DIR
  VPS_PORT
)

is_wanted() {
  local key="$1"
  for k in "${REQUIRED_SECRETS[@]}"; do
    [ "$k" = "$key" ] && return 0
  done
  return 1
}

pushed=0
skipped=0

while IFS= read -r line || [ -n "$line" ]; do
  # Trim CR and skip comments / blank lines
  line="${line%$'\r'}"
  case "$line" in
    ''|\#*) continue ;;
  esac

  # Only process KEY=VALUE lines
  [[ "$line" == *=* ]] || continue
  key="${line%%=*}"
  val="${line#*=}"

  # Strip matching surrounding quotes if present
  if [[ "$val" =~ ^\"(.*)\"$ ]]; then
    val="${BASH_REMATCH[1]}"
  elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
    val="${BASH_REMATCH[1]}"
  fi

  is_wanted "$key" || continue

  if [ -z "$val" ]; then
    echo "skip (empty): $key"
    skipped=$((skipped + 1))
    continue
  fi

  if [ "$DRY_RUN" = true ]; then
    echo "would set:    $key"
  else
    printf '%s' "$val" | gh secret set "$key"
    echo "set:          $key"
  fi
  pushed=$((pushed + 1))
done < "$ENV_FILE"

echo "Done. Pushed/matched: $pushed, skipped (empty): $skipped."

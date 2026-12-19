#!/usr/bin/env bash
# Push GitHub Actions secrets required by .github/workflows/deploy.yml
# from an env file (default: .env) using the GitHub CLI (`gh`).
#
# Usage:
#   bash k8s/push-github-secrets.sh [ENV_FILE] [--dry-run]
#
# Pushes VITE_SERVER_URL and the VITE_FIREBASE_* build values plus the VPS
# deployment secrets. VITE_SERVER_URL falls back to PUBLIC_URL from the same env
# file when it is blank. Missing required values are warned about, never pushed
# as empty strings (so existing GitHub secrets are not wiped).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

ENV_FILE="$REPO_ROOT/.env"
DRY_RUN=false

for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    -h|--help)
      sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) ENV_FILE="$arg" ;;
  esac
done

[ -f "$ENV_FILE" ] || { echo "Error: env file not found: $ENV_FILE" >&2; exit 1; }
command -v gh >/dev/null 2>&1 || { echo "Error: GitHub CLI (gh) is not installed." >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "Error: gh is not authenticated. Run 'gh auth login'." >&2; exit 1; }

# Secrets consumed by .github/workflows/deploy.yml.
# The web image build needs all of these VITE_* values (client/Dockerfile).
REQUIRED_SECRETS=(
  VITE_SERVER_URL
  VITE_FIREBASE_API_KEY
  VITE_FIREBASE_AUTH_DOMAIN
  VITE_FIREBASE_PROJECT_ID
  VITE_FIREBASE_APP_ID
  VITE_FIREBASE_STORAGE_BUCKET
  VITE_FIREBASE_MESSAGING_SENDER_ID
  VITE_BRAND_NAME
  VITE_SUPPORT_EMAIL
  VITE_RAZORPAY_KEY_ID
  VPS_HOST
  VPS_USER
  VPS_SSH_KEY
  VPS_APP_DIR
  VPS_PORT
)

# Dockerfile hard-fails on these five; the rest are optional build args.
REQUIRED_VITE_SECRETS=(
  VITE_SERVER_URL
  VITE_FIREBASE_API_KEY
  VITE_FIREBASE_AUTH_DOMAIN
  VITE_FIREBASE_PROJECT_ID
  VITE_FIREBASE_APP_ID
)

declare -A ENV_VALUES=()

# Read the env file once so PUBLIC_URL can be used as a fallback regardless of
# the order in which VITE_SERVER_URL / PUBLIC_URL appear in the file.
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  case "$line" in
    ''|\#*) continue ;;
  esac
  [[ "$line" == *=* ]] || continue

  key="${line%%=*}"
  val="${line#*=}"

  # Strip matching surrounding quotes if present.
  if [[ "$val" =~ ^\"(.*)\"$ ]]; then
    val="${BASH_REMATCH[1]}"
  elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
    val="${BASH_REMATCH[1]}"
  fi

  ENV_VALUES["$key"]="$val"
done < "$ENV_FILE"

# client/Dockerfile requires VITE_SERVER_URL at build time. A same-origin
# deployment already has PUBLIC_URL in .env, so use it when VITE_SERVER_URL is
# blank instead of letting the GitHub Actions build fail.
if [ -z "${ENV_VALUES[VITE_SERVER_URL]:-}" ] && [ -n "${ENV_VALUES[PUBLIC_URL]:-}" ]; then
  ENV_VALUES[VITE_SERVER_URL]="${ENV_VALUES[PUBLIC_URL]}"
  echo "note: VITE_SERVER_URL was empty; using PUBLIC_URL from $ENV_FILE"
fi

missing=()
for key in "${REQUIRED_VITE_SECRETS[@]}"; do
  [ -n "${ENV_VALUES[$key]:-}" ] || missing+=("$key")
done

if [ "${#missing[@]}" -gt 0 ]; then
  echo "WARNING: missing required VITE_* value(s) in $ENV_FILE: ${missing[*]}" >&2
  echo "  client/Dockerfile will fail the web image build while these are empty." >&2
  echo "  Set them (or PUBLIC_URL for VITE_SERVER_URL) and re-run this script." >&2
fi

pushed=0
skipped=0

for key in "${REQUIRED_SECRETS[@]}"; do
  val="${ENV_VALUES[$key]:-}"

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
done

echo "Done. Pushed/matched: $pushed, skipped (empty): $skipped."

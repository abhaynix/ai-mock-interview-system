#!/usr/bin/env bash
# Setup script for a single-node K3s cluster for InterviewIQ.AI.
# Installs system prerequisites, configures sysctl/firewall, installs K3s
# (with Traefik disabled so Caddy owns ports 80/443), sets up kubeconfig,
# installs kubeconform, and prepares the `interviewiq` namespace.
#
# Usage:
#   sudo bash k8s/setup-k3s.sh [OPTIONS]
#
# Options:
#   --from-env          Create/update `interviewiq-secrets` from ./.env
#   --apply             Apply k8s/ manifests except secret.example.yaml after
#                       setup (requires the real interviewiq-secrets Secret)
#   --skip-kubeconform  Skip installing kubeconform
#   --help              Show this help message
#
# Optional environment variables for private GHCR images:
#   GHCR_USER           GitHub username
#   GHCR_TOKEN          GitHub PAT with read:packages scope

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

FROM_ENV=false
APPLY_MANIFESTS=false
INSTALL_KUBECONFORM=true
KUBECONFORM_VERSION="0.6.7"
WEB_IMAGE="ghcr.io/abhaynix/ai-mock-interview-web:latest"
WEB_PREFLIGHT_OK=true

usage() {
  sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'
}

log()  { printf '\n\033[1;34m[k3s-setup]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[warn]\033[0m %s\n' "$*" >&2; }
err()  { printf '\033[1;31m[error]\033[0m %s\n' "$*" >&2; exit 1; }

# `kubectl apply -f k8s/` would also create `interviewiq-secrets-example`,
# an inert template that has no business running in the cluster.
apply_manifests() {
  local manifest
  for manifest in "$REPO_ROOT"/k8s/*.yaml; do
    [ -e "$manifest" ] || continue
    [ "$(basename "$manifest")" = "secret.example.yaml" ] && continue
    kubectl apply -f "$manifest"
  done
}

# Brief pre-flight check: Caddy needs 80/443 and K3s needs to pull the public
# image. If either looks broken, warn and skip the `deploy/web` rollout wait
# instead of blocking the whole setup on a pod that cannot start.
preflight_web() {
  log "Pre-flight check for web image and ports 80/443..."

  if command -v ss >/dev/null 2>&1 && grep -qE ':(80|443)\b' <<<"$(ss -tln 2>/dev/null)"; then
    warn "Ports 80 or 443 are currently in use; the Caddy Service needs them."
    if command -v docker >/dev/null 2>&1 \
      && grep -qE '(0\.0\.0\.0|:::|127\.0\.0\.1):(80|443)->' <<<"$(docker ps --format '{{.Ports}}' 2>/dev/null)"; then
      warn "Docker Compose still publishes those ports. Stop it first:"
      warn "  docker compose -p interviewiq down   # or: docker compose down"
    else
      warn "Stop nginx/apache or any other listener before deploying k8s/web-caddy.yaml."
    fi
    WEB_PREFLIGHT_OK=false
  fi

  if command -v docker >/dev/null 2>&1; then
    if ! docker manifest inspect "$WEB_IMAGE" >/dev/null 2>&1; then
      warn "Cannot pull/inspect $WEB_IMAGE."
      warn "Make the GHCR package public, or set GHCR_USER and GHCR_TOKEN so"
      warn "this script creates the ghcr-pull imagePullSecret for the web pod."
      WEB_PREFLIGHT_OK=false
    fi
  else
    warn "Docker is not available here, so $WEB_IMAGE cannot be pre-checked."
    warn "If the GHCR package is private, set GHCR_USER and GHCR_TOKEN."
    WEB_PREFLIGHT_OK=false
  fi
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --from-env)         FROM_ENV=true ;;
    --apply)            APPLY_MANIFESTS=true ;;
    --skip-kubeconform) INSTALL_KUBECONFORM=false ;;
    -h|--help)          usage; exit 0 ;;
    *)                  err "Unknown option: $1 (run with --help)" ;;
  esac
  shift
done

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  err "Please run as root or with sudo: sudo bash $0 $*"
fi

if [ "$(uname -s)" != "Linux" ]; then
  err "K3s requires a Linux host (detected: $(uname -s))."
fi

# 1. Install base OS prerequisites
log "Installing system prerequisites..."
if command -v apt-get >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates git tar jq iptables open-iscsi iproute2
elif command -v dnf >/dev/null 2>&1; then
  dnf install -y -q curl ca-certificates git tar jq iptables iscsi-initiator-utils iproute
elif command -v yum >/dev/null 2>&1; then
  yum install -y -q curl ca-certificates git tar jq iptables iscsi-initiator-utils iproute
elif command -v apk >/dev/null 2>&1; then
  apk add --no-cache curl ca-certificates git tar jq iptables open-iscsi iproute2 bash
else
  warn "Unsupported package manager. Ensure curl, ca-certificates, git, tar, and iptables are installed."
fi

# 2. Kernel / sysctl tuning for K3s and Node.js pods
log "Configuring kernel sysctl settings..."
cat <<'EOF' > /etc/sysctl.d/99-k3s-interviewiq.conf
net.ipv4.ip_forward = 1
net.ipv6.conf.all.forwarding = 1
fs.inotify.max_user_watches = 524288
fs.inotify.max_user_instances = 512
EOF
sysctl --system >/dev/null 2>&1 || sysctl -p /etc/sysctl.d/99-k3s-interviewiq.conf >/dev/null

# 3. Warn if the web pod cannot start (ports held or GHCR image unavailable)
preflight_web

# 4. Open firewall ports if UFW is active
if command -v ufw >/dev/null 2>&1 && grep -q "Status: active" <<<"$(ufw status 2>/dev/null)"; then
  log "UFW is active; allowing HTTP (80), HTTPS (443), and K3s API (6443)..."
  ufw allow 80/tcp >/dev/null
  ufw allow 443/tcp >/dev/null
  ufw allow 6443/tcp >/dev/null
  ufw allow in on cni0 >/dev/null 2>&1 || true
  ufw allow in on flannel.1 >/dev/null 2>&1 || true
fi

# 5. Install K3s (disable Traefik so Caddy owns ports 80/443 via ServiceLB)
if command -v k3s >/dev/null 2>&1 && systemctl is-active --quiet k3s 2>/dev/null; then
  log "K3s is already installed and running."
else
  log "Installing K3s (with --disable traefik)..."
  curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="server --disable traefik --write-kubeconfig-mode 644" sh -
fi

export KUBECONFIG=/etc/rancher/k3s/k3s.yaml

log "Waiting for K3s node to become Ready..."
for _ in $(seq 1 30); do
  if kubectl get nodes >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
kubectl wait --for=condition=Ready node --all --timeout=120s

# 6. Configure kubeconfig for the invoking user and shell sessions
cat <<'EOF' > /etc/profile.d/k3s-kubeconfig.sh
export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
EOF
chmod 644 /etc/profile.d/k3s-kubeconfig.sh

if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ]; then
  USER_HOME="$(getent passwd "$SUDO_USER" | cut -d: -f6)"
  if [ -n "$USER_HOME" ] && [ -d "$USER_HOME" ]; then
    mkdir -p "$USER_HOME/.kube"
    cp /etc/rancher/k3s/k3s.yaml "$USER_HOME/.kube/config"
    chown -R "$SUDO_USER:$SUDO_USER" "$USER_HOME/.kube"
    chmod 600 "$USER_HOME/.kube/config"
    log "Copied kubeconfig to $USER_HOME/.kube/config"
  fi
fi

# 7. Install kubeconform for validating k8s/ manifests
if [ "$INSTALL_KUBECONFORM" = true ]; then
  if command -v kubeconform >/dev/null 2>&1; then
    log "kubeconform is already installed ($(kubeconform -v 2>/dev/null || echo 'ok'))."
  else
    ARCH="$(uname -m)"
    case "$ARCH" in
      x86_64|amd64)  KC_ARCH="amd64" ;;
      aarch64|arm64) KC_ARCH="arm64" ;;
      *)             KC_ARCH="" ;;
    esac
    if [ -n "$KC_ARCH" ]; then
      log "Installing kubeconform v${KUBECONFORM_VERSION} (${KC_ARCH})..."
      TMP_DIR="$(mktemp -d)"
      curl -fsSL "https://github.com/yannh/kubeconform/releases/download/v${KUBECONFORM_VERSION}/kubeconform-linux-${KC_ARCH}.tar.gz" \
        | tar -xz -C "$TMP_DIR" kubeconform
      install -m 0755 "$TMP_DIR/kubeconform" /usr/local/bin/kubeconform
      rm -rf "$TMP_DIR"
    else
      warn "Skipping kubeconform: unsupported architecture ($ARCH)."
    fi
  fi
fi

# 8. Create the `interviewiq` namespace
log "Applying k8s/namespace.yaml..."
kubectl apply -f "$REPO_ROOT/k8s/namespace.yaml"

# 9. Optional GHCR image pull secret for private packages
if [ -n "${GHCR_USER:-}" ] && [ -n "${GHCR_TOKEN:-}" ]; then
  log "Creating ghcr-pull docker-registry secret..."
  kubectl -n interviewiq create secret docker-registry ghcr-pull \
    --docker-server=ghcr.io \
    --docker-username="$GHCR_USER" \
    --docker-password="$GHCR_TOKEN" \
    --dry-run=client -o yaml | kubectl apply -f -
  kubectl -n interviewiq patch serviceaccount default \
    -p '{"imagePullSecrets":[{"name":"ghcr-pull"}]}'
fi

# 10. Create interviewiq-secrets if requested or if k8s/secret.yaml exists
if kubectl -n interviewiq get secret interviewiq-secrets >/dev/null 2>&1; then
  log "Secret 'interviewiq-secrets' already exists in namespace 'interviewiq'."
elif [ -f "$REPO_ROOT/k8s/secret.yaml" ]; then
  log "Applying k8s/secret.yaml..."
  kubectl apply -f "$REPO_ROOT/k8s/secret.yaml"
elif [ "$FROM_ENV" = true ]; then
  [ -f "$REPO_ROOT/.env" ] || err "--from-env was specified, but $REPO_ROOT/.env was not found."
  log "Creating secret 'interviewiq-secrets' from .env..."
  kubectl -n interviewiq create secret generic interviewiq-secrets \
    --from-env-file="$REPO_ROOT/.env" \
    --dry-run=client -o yaml | kubectl apply -f -
else
  warn "Secret 'interviewiq-secrets' does not exist yet."
  warn "Create it before applying manifests using one of:"
  warn "  1) cp k8s/secret.example.yaml k8s/secret.yaml && edit it && kubectl apply -f k8s/secret.yaml"
  warn "  2) kubectl -n interviewiq create secret generic interviewiq-secrets --from-env-file=.env"
fi

# 11. Optionally apply all manifests and wait for rollout
if [ "$APPLY_MANIFESTS" = true ]; then
  if ! kubectl -n interviewiq get secret interviewiq-secrets >/dev/null 2>&1; then
    err "Cannot --apply without 'interviewiq-secrets' in namespace 'interviewiq'."
  fi
  if command -v kubeconform >/dev/null 2>&1; then
    log "Validating manifests with kubeconform..."
    manifests=()
    for manifest in "$REPO_ROOT"/k8s/*.yaml; do
      [ -e "$manifest" ] || continue
      [ "$(basename "$manifest")" = "secret.example.yaml" ] && continue
      manifests+=("$manifest")
    done
    kubeconform -strict -summary "${manifests[@]}"
  fi
  log "Applying k8s/ manifests (skipping secret.example.yaml)..."
  apply_manifests
  log "Waiting for deployments to roll out..."
  kubectl -n interviewiq rollout status deployment/valkey --timeout=120s
  kubectl -n interviewiq rollout status deployment/backend --timeout=120s
  if [ "$WEB_PREFLIGHT_OK" = true ]; then
    kubectl -n interviewiq rollout status deployment/web --timeout=120s
  else
    warn "Skipping deploy/web rollout wait: pre-flight check did not pass."
    warn "After fixing ports/GHCR access, wait manually with:"
    warn "  kubectl -n interviewiq rollout status deploy/web --timeout=120s"
  fi
fi

log "K3s cluster status:"
kubectl get nodes
kubectl -n interviewiq get pods,svc,hpa 2>/dev/null || true

cat <<'EOF'

Done! Next steps if you haven't deployed yet:
  1. Edit k8s/configmap.yaml with your CLIENT_URL and SITE_ADDRESS.
  2. Ensure `interviewiq-secrets` is created in the `interviewiq` namespace.
  3. Apply manifests. Avoid `kubectl apply -f k8s/`: it would create the
     inert interviewiq-secrets-example Secret. Use this script with --apply,
     or apply every manifest except the template:
       for f in k8s/*.yaml; do
         [ "$(basename "$f")" = "secret.example.yaml" ] && continue
         kubectl apply -f "$f"
       done
       kubectl -n interviewiq rollout status deploy/backend deploy/web deploy/valkey
EOF

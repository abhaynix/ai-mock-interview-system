# Kubernetes (K3s) manifests

Production manifests for a single-node K3s cluster, equivalent to the Compose
stack in `docker-compose.yml` (which stays the way to run locally). Everything
lives in the `interviewiq` namespace.

| File | What it defines |
| --- | --- |
| `namespace.yaml` | the `interviewiq` namespace |
| `configmap.yaml` | non-secret settings (`CLIENT_URL`, `SITE_ADDRESS`, `REDIS_URL`, ...) |
| `secret.example.yaml` | template for the `interviewiq-secrets` Secret (never applied as is) |
| `valkey.yaml` | Valkey Deployment + Service |
| `backend.yaml` | API Deployment (2 replicas) + `backend-headless` Service |
| `web-caddy.yaml` | Caddy Deployment, `LoadBalancer` Service and 1Gi certificate volume |
| `hpa.yaml` | HorizontalPodAutoscaler: backend 2 to 4 pods at 70% CPU |
| `pdb.yaml` | PodDisruptionBudget: at least 1 backend pod during drains |
| `networkpolicy.yaml` | only `app: backend` pods may reach Valkey on 6379 |
| `otelcol.yaml` | optional OpenTelemetry Collector |

## Before the first apply

1. Run K3s with `--disable traefik`, so the `web` Service can own ports 80/443.
2. Set `CLIENT_URL` and `SITE_ADDRESS` in `configmap.yaml`.
3. Create the Secret. `secret.example.yaml` is deliberately not named
   `interviewiq-secrets`, so applying the whole directory never overwrites real
   credentials:

   ```bash
   cp k8s/secret.example.yaml k8s/secret.yaml   # git-ignored
   # edit k8s/secret.yaml: rename it to interviewiq-secrets, fill in the values
   kubectl apply -f k8s/namespace.yaml
   kubectl apply -f k8s/secret.yaml
   ```

## Apply

Do **not** run `kubectl apply -f k8s/`: that would also create the inert
`interviewiq-secrets-example` Secret. Apply every manifest except the template:

```bash
for f in k8s/*.yaml; do
  [ "$(basename "$f")" = "secret.example.yaml" ] && continue
  kubectl apply -f "$f"
done
kubectl -n interviewiq rollout status deploy/backend deploy/web deploy/valkey
```

`sudo bash k8s/setup-k3s.sh --apply` does the same filtering and skips waiting
on `deploy/web` when ports 80/443 are held or the GHCR image cannot be pulled.

CI builds `linux/arm64` images and pushes them to
`ghcr.io/abhaynix/ai-mock-interview-backend` and
`ghcr.io/abhaynix/ai-mock-interview-web`, tagged with the commit SHA and
`latest`. The `web` image needs the same `VITE_*` build arguments as Compose (CI
reads them from repository secrets).

## Install K3s (once, on the VPS)

```bash
curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="server --disable traefik --write-kubeconfig-mode 644" sh -
kubectl get nodes
```

`--disable traefik` frees ports 80/443 for the `web` Service (K3s ServiceLB).
Stop Docker Compose first if it still holds those ports.

## Create the Secret from `.env`

`.env` is the Compose file (`KEY=value` lines). Keep only the credentials, not the
non-secret settings the ConfigMap owns (`CLIENT_URL`, `REDIS_URL`, ...):

```bash
kubectl apply -f k8s/namespace.yaml
kubectl -n interviewiq create secret generic interviewiq-secrets --from-env-file=.env
```

Re-run with `--dry-run=client -o yaml | kubectl apply -f -` to update it.
Never commit `.env` or a filled-in Secret.

## Private images

GHCR packages inherit the repository's visibility. A private package makes K3s
show `ImagePullBackOff` for `deploy/web` (and `backend`). Either make both
packages public (GHCR -> package settings -> Change visibility), or create a pull
secret and add it to the ServiceAccount:

```bash
kubectl -n interviewiq create secret docker-registry ghcr-pull \
  --docker-server=ghcr.io --docker-username=<user> --docker-password=<PAT with read:packages>
kubectl -n interviewiq patch serviceaccount default -p '{"imagePullSecrets":[{"name":"ghcr-pull"}]}'
```

## CI/CD secrets

`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_APP_DIR` (a git checkout of the repo on
the VPS), optional `VPS_PORT`, and the `VITE_*` build values (`VITE_SERVER_URL`,
`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`,
`VITE_FIREBASE_APP_ID`, optional `VITE_FIREBASE_STORAGE_BUCKET`,
`VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_BRAND_NAME`, `VITE_SUPPORT_EMAIL`,
`VITE_RAZORPAY_KEY_ID` — public key only, never `RAZORPAY_KEY_SECRET`).
Push them from the Compose `.env` with:

```bash
bash k8s/push-github-secrets.sh .env          # add --dry-run to preview
```

`VITE_SERVER_URL` falls back to `PUBLIC_URL` from `.env` when it is blank, and
the script warns about any missing required `VITE_*` value. The workflow also
fails fast before Buildx when one is empty, naming this script in the error.
On every push to `main` the workflow applies every manifest except
`secret.example.yaml`, runs `kubectl set image` with the new SHA and waits on
`rollout status` for `backend` and `web` (120s each); a failed rollout is undone.

## Verify

```bash
kubectl get pods,hpa -n interviewiq
curl -fsS https://<your-domain>/api/health
```

## Checks

```bash
cd server && npm test -- k8s.test.js        # wiring between the manifests + scripts
bash -n k8s/push-github-secrets.sh k8s/setup-k3s.sh
kubeconform -strict -summary k8s/           # Kubernetes schema validation
```

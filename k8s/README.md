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

```bash
kubectl apply -f k8s/
kubectl -n interviewiq rollout status deploy/backend deploy/web deploy/valkey
```

The `api` and `web` images (`ghcr.io/abhaynix/ai-mock-interview-system/{api,web}`)
are built from `server/` and `client/`. The `web` image needs the same
`VITE_*` build arguments as in Compose.

## Checks

```bash
cd server && npm test -- k8s.test.js        # wiring between the manifests
kubeconform -strict -summary k8s/           # Kubernetes schema validation
```

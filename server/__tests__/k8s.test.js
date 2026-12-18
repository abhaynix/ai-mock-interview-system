import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { parse, parseAllDocuments } from "yaml";
import { REQUIRED_ENV } from "../config/env.js";

// Checks that the K3s manifests in k8s/ agree with each other and with the
// app. Schema validity is checked separately (kubeconform); this catches the
// mistakes a schema cannot: a Service whose selector matches no pod, a port that
// differs from the one the app listens on, an env var no ConfigMap provides.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const k8sDir = path.join(repoRoot, "k8s");
const NAMESPACE = "interviewiq";
// Created by the operator (kubectl create secret), never committed.
const REAL_SECRET = "interviewiq-secrets";
// Matches server/config/shutdown.js (timeoutMs) and the Caddy `dynamic a` refresh.
const SHUTDOWN_TIMEOUT_SECONDS = 10;
const CADDY_REFRESH_SECONDS = 5;

const manifestFiles = fs.existsSync(k8sDir)
  ? fs.readdirSync(k8sDir).filter((name) => /\.ya?ml$/.test(name)).sort()
  : [];

const docs = manifestFiles.flatMap((file) =>
  parseAllDocuments(fs.readFileSync(path.join(k8sDir, file), "utf8"))
    .map((doc) => {
      if (doc.errors.length > 0) throw new Error(`${file}: ${doc.errors[0].message}`);
      return doc.toJS();
    })
    .filter(Boolean)
    .map((manifest) => ({ file, ...manifest })),
);

const ofKind = (kind) => docs.filter((doc) => doc.kind === kind);
const named = (kind, name) => {
  const found = ofKind(kind).find((doc) => doc.metadata.name === name);
  if (!found) throw new Error(`${kind}/${name} is not defined in k8s/`);
  return found;
};
const podSpec = (workload) => workload.spec.template.spec;
const container = (workload, name = workload.metadata.name) =>
  podSpec(workload).containers.find((c) => c.name === name);
const configData = () => named("ConfigMap", "interviewiq-config").data;
const isSubset = (small, big) => Object.entries(small).every(([k, v]) => big?.[k] === v);

describe("k8s manifests", () => {
  it("define every file the deployment guide lists", () => {
    expect(manifestFiles).toEqual(
      expect.arrayContaining([
        "namespace.yaml",
        "configmap.yaml",
        "secret.example.yaml",
        "valkey.yaml",
        "backend.yaml",
        "web-caddy.yaml",
        "otelcol.yaml",
        "hpa.yaml",
        "pdb.yaml",
        "networkpolicy.yaml",
      ]),
    );
  });

  it("create the interviewiq namespace and put everything else in it", () => {
    expect(named("Namespace", NAMESPACE)).toBeDefined();
    const others = docs.filter((doc) => doc.kind !== "Namespace");
    expect(others.length).toBeGreaterThan(0);
    for (const doc of others) {
      expect({ resource: `${doc.kind}/${doc.metadata.name}`, ns: doc.metadata.namespace }).toEqual({
        resource: `${doc.kind}/${doc.metadata.name}`,
        ns: NAMESPACE,
      });
    }
  });

  describe("secrets", () => {
    const placeholder = /^(|<.*>|.*(change|replace)[-_]?me.*)$/i;

    it("commit only an inert example, never the secret the pods read", () => {
      const secrets = ofKind("Secret");
      expect(secrets).toHaveLength(1);
      // `kubectl apply -f k8s/` applies this file too. If it carried the real
      // name, every deploy would overwrite production secrets with placeholders.
      expect(secrets[0].file).toBe("secret.example.yaml");
      expect(secrets[0].metadata.name).not.toBe(REAL_SECRET);
      expect(manifestFiles).not.toContain("secret.yaml");
    });

    it("hold only empty or placeholder values", () => {
      const [secret] = ofKind("Secret");
      const values = { ...secret.data, ...secret.stringData };
      expect(Object.keys(values).length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(values)) {
        expect({ key, placeholder: placeholder.test(String(value)) }).toEqual({ key, placeholder: true });
      }
    });

    it("list every variable the API needs to boot", () => {
      const [secret] = ofKind("Secret");
      const keys = Object.keys({ ...secret.data, ...secret.stringData });
      // CLIENT_URL is not a secret; the ConfigMap provides it.
      const needed = [...REQUIRED_ENV.filter((name) => name !== "CLIENT_URL"), "DIRECT_URL", "JWT_ACCESS_SECRET"];
      expect(keys).toEqual(expect.arrayContaining(needed));
      expect(configData().CLIENT_URL).toBeTruthy();
    });

    it("are git-ignored once filled in", () => {
      const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
      expect(gitignore.split("\n").map((line) => line.trim())).toContain("k8s/secret.yaml");
    });
  });

  describe("backend", () => {
    const backend = () => named("Deployment", "backend");

    it("runs 2 replicas and rolls out without dropping capacity", () => {
      expect(backend().spec.replicas).toBe(2);
      expect(backend().spec.strategy).toEqual({
        type: "RollingUpdate",
        rollingUpdate: { maxSurge: 1, maxUnavailable: 0 },
      });
    });

    it("listens on 8000 and takes traffic only once /api/health passes", () => {
      const api = container(backend());
      expect(api.ports.map((p) => p.containerPort)).toContain(8000);
      expect(configData().PORT).toBe("8000");
      expect(api.readinessProbe.httpGet).toMatchObject({ path: "/api/health", port: 8000 });
      expect(api.startupProbe.httpGet).toMatchObject({ path: "/api/health", port: 8000 });
      // Startup runs `prisma migrate deploy` and may wake Neon: allow >= 2 minutes.
      const { failureThreshold, periodSeconds } = api.startupProbe;
      expect(failureThreshold * periodSeconds).toBeGreaterThanOrEqual(120);
    });

    it("trusts two proxy hops (Cloudflare, then Caddy) so users are limited by real IP", () => {
      expect(configData().TRUST_PROXY_HOPS).toBe("2");
    });

    it("keeps the pooled DATABASE_URL example on the -pooler host with pool tuning", () => {
      const [secret] = ofKind("Secret");
      const values = { ...secret.data, ...secret.stringData };
      expect(values.DATABASE_URL).toMatch(/-pooler\./);
      for (const param of ["sslmode=require", "connection_limit=10", "connect_timeout=15", "pool_timeout=15"]) {
        expect(values.DATABASE_URL).toContain(param);
      }
      expect(values.DIRECT_URL).not.toMatch(/-pooler/);
    });

    it("does not restart pods when the database is down", () => {
      // /api/health returns 503 while Postgres is unreachable. As a liveness
      // probe that would restart every pod during a database blip, and the
      // restarts cannot fix the database. Liveness only checks the process.
      const { livenessProbe } = container(backend());
      expect(livenessProbe).toBeDefined();
      expect(livenessProbe.httpGet?.path).not.toBe("/api/health");
    });

    it("requests 250m/512Mi and is capped at 800m/2Gi", () => {
      expect(container(backend()).resources).toEqual({
        requests: { cpu: "250m", memory: "512Mi" },
        limits: { cpu: "800m", memory: "2Gi" },
      });
    });

    it("drains before it stops, within the grace period", () => {
      const preStop = container(backend()).lifecycle.preStop.exec.command.join(" ");
      const sleepSeconds = Number(/sleep (\d+)/.exec(preStop)?.[1]);
      // Caddy re-resolves the headless Service every few seconds; wait longer
      // than that so no new request arrives after SIGTERM.
      expect(sleepSeconds).toBeGreaterThan(CADDY_REFRESH_SECONDS);
      expect(podSpec(backend()).terminationGracePeriodSeconds).toBeGreaterThanOrEqual(
        sleepSeconds + SHUTDOWN_TIMEOUT_SECONDS + 5,
      );
    });

    it("runs as the unprivileged user the image creates", () => {
      expect(podSpec(backend()).securityContext).toMatchObject({ runAsNonRoot: true, runAsUser: 1001 });
      expect(container(backend()).securityContext).toMatchObject({
        allowPrivilegeEscalation: false,
        capabilities: { drop: ["ALL"] },
      });
    });

    it("gets config from the ConfigMap and credentials from interviewiq-secrets", () => {
      const refs = container(backend()).envFrom;
      expect(refs).toEqual(
        expect.arrayContaining([
          { configMapRef: { name: "interviewiq-config" } },
          { secretRef: { name: REAL_SECRET } },
        ]),
      );
    });

    it("keeps the Dash0 token away from the API (only the collector needs it)", () => {
      const env = container(backend()).env ?? [];
      expect(env).toEqual(expect.arrayContaining([{ name: "DASH0_AUTH_TOKEN", value: "" }]));
    });

    it("is reached by Caddy through a headless Service", () => {
      const service = named("Service", "backend-headless");
      expect(service.spec.clusterIP).toBe("None");
      expect(service.spec.ports.map((p) => [p.port, p.targetPort])).toEqual([[8000, 8000]]);
      expect(isSubset(service.spec.selector, backend().spec.template.metadata.labels)).toBe(true);
      // Pods that are not ready must not appear in DNS.
      expect(service.spec.publishNotReadyAddresses ?? false).toBe(false);
    });
  });

  describe("valkey", () => {
    it("serves the REDIS_URL the API is given, inside its memory limit", () => {
      const service = named("Service", "valkey");
      expect(service.spec.type ?? "ClusterIP").toBe("ClusterIP");
      expect(service.spec.ports.map((p) => p.port)).toEqual([6379]);
      expect(configData().REDIS_URL).toBe("redis://valkey:6379");

      const valkey = container(named("Deployment", "valkey"));
      expect(valkey.resources.limits.memory).toBe("256Mi");
      // Without maxmemory the process grows until the kernel kills it.
      const maxmemory = valkey.args[valkey.args.indexOf("--maxmemory") + 1];
      expect(parseInt(maxmemory, 10)).toBeLessThan(256);
      expect(valkey.readinessProbe.exec.command).toEqual(expect.arrayContaining(["valkey-cli", "ping"]));
    });
  });

  describe("web (Caddy)", () => {
    const web = () => named("Deployment", "web");

    it("proxies /api to the backend headless Service", () => {
      expect(configData().BACKEND_UPSTREAM).toBe("backend-headless");
      expect(container(web()).envFrom).toEqual(
        expect.arrayContaining([{ configMapRef: { name: "interviewiq-config" } }]),
      );
    });

    it("is exposed through a LoadBalancer on 80, 443 and 443/udp", () => {
      const service = named("Service", "web");
      expect(service.spec.type).toBe("LoadBalancer");
      expect(service.spec.ports.map((p) => `${p.port}/${p.protocol ?? "TCP"}`).sort()).toEqual(
        ["443/TCP", "443/UDP", "80/TCP"],
      );
      expect(isSubset(service.spec.selector, web().spec.template.metadata.labels)).toBe(true);
    });

    it("keeps certificates on a 1Gi volume mounted at /data", () => {
      const claim = named("PersistentVolumeClaim", "web-caddy-data");
      expect(claim.spec.resources.requests.storage).toBe("1Gi");
      expect(claim.spec.accessModes).toEqual(["ReadWriteOnce"]);
      expect(container(web()).volumeMounts).toEqual(
        expect.arrayContaining([expect.objectContaining({ name: "caddy-data", mountPath: "/data" })]),
      );
      expect(podSpec(web()).volumes).toEqual(
        expect.arrayContaining([{ name: "caddy-data", persistentVolumeClaim: { claimName: "web-caddy-data" } }]),
      );
    });

    it("is ready only when Caddy's admin API has loaded the config", () => {
      expect(container(web()).readinessProbe.exec.command.join(" ")).toContain("127.0.0.1:2019/config/");
    });
  });

  describe("otelcol", () => {
    it("ships the same collector config as the Compose stack", () => {
      const configMap = named("ConfigMap", "otelcol-config");
      expect(parse(configMap.data["config.yaml"])).toEqual(
        parse(fs.readFileSync(path.join(repoRoot, "otelcol.yaml"), "utf8")),
      );
    });

    it("starts without Dash0 credentials, like the Compose profile", () => {
      // An empty exporter endpoint stops the collector from starting.
      expect(configData().DASH0_OTLP_ENDPOINT).toBeTruthy();
      const refs = container(named("Deployment", "otelcol")).envFrom;
      expect(refs).toEqual(expect.arrayContaining([{ secretRef: { name: REAL_SECRET, optional: true } }]));
    });
  });

  describe("availability and isolation", () => {
    it("autoscales the backend from 2 to 4 pods at 70% CPU", () => {
      const hpa = named("HorizontalPodAutoscaler", "backend");
      expect(hpa.apiVersion).toBe("autoscaling/v2");
      expect(hpa.spec.scaleTargetRef).toMatchObject({ kind: "Deployment", name: "backend" });
      expect(hpa.spec.minReplicas).toBe(2);
      expect(hpa.spec.maxReplicas).toBe(4);
      expect(hpa.spec.metrics[0].resource).toMatchObject({
        name: "cpu",
        target: { type: "Utilization", averageUtilization: 70 },
      });
      // The HPA needs the CPU request to compute a percentage.
      expect(container(named("Deployment", "backend")).resources.requests.cpu).toBeTruthy();
    });

    it("keeps one backend pod during voluntary disruptions", () => {
      const pdb = named("PodDisruptionBudget", "backend");
      expect(pdb.spec.minAvailable).toBe(1);
      expect(pdb.spec.selector.matchLabels).toEqual({ app: "backend" });
    });

    it("lets only backend pods reach Valkey on 6379", () => {
      const policy = named("NetworkPolicy", "valkey-allow-backend");
      expect(policy.spec.podSelector.matchLabels).toEqual({ app: "valkey" });
      expect(policy.spec.policyTypes).toEqual(["Ingress"]);
      expect(policy.spec.ingress).toHaveLength(1);
      expect(policy.spec.ingress[0].from).toEqual([{ podSelector: { matchLabels: { app: "backend" } } }]);
      expect(policy.spec.ingress[0].ports).toEqual([{ protocol: "TCP", port: 6379 }]);
    });
  });

  describe("CI/CD workflow", () => {
    const workflow = parse(fs.readFileSync(path.join(repoRoot, ".github/workflows/deploy.yml"), "utf8"));

    it("keeps the test jobs and adds validate-k8s", () => {
      expect(Object.keys(workflow.jobs)).toEqual(
        expect.arrayContaining(["test-server", "test-client", "validate-compose", "validate-k8s"]),
      );
    });

    it("builds arm64 images named like the manifests and rolls them out", () => {
      const text = fs.readFileSync(path.join(repoRoot, ".github/workflows/deploy.yml"), "utf8");
      const images = {
        backend: container(named("Deployment", "backend")).image,
        web: container(named("Deployment", "web")).image,
      };
      expect(images.backend).toMatch(/\/ai-mock-interview-backend:/);
      expect(images.web).toMatch(/\/ai-mock-interview-web:/);
      expect(text).toContain("ai-mock-interview-backend:${{ github.sha }}");
      expect(text).toContain("ai-mock-interview-web:${{ github.sha }}");
      expect(text).toContain("platforms: linux/arm64");
      expect(text).toMatch(/rollout status deployment\/backend --timeout=120s/);
      expect(text).toMatch(/rollout status deployment\/web --timeout=120s/);
      expect(text).toContain("set image deployment/backend");
      expect(text).toContain("set image deployment/web");
    });
  });

  describe("deployment scripts", () => {
    const pushScript = fs.readFileSync(path.join(repoRoot, "k8s/push-github-secrets.sh"), "utf8");
    const setupScript = fs.readFileSync(path.join(repoRoot, "k8s/setup-k3s.sh"), "utf8");
    const workflowText = fs.readFileSync(path.join(repoRoot, ".github/workflows/deploy.yml"), "utf8");

    it("pushes VITE_SERVER_URL with a PUBLIC_URL fallback and warns on missing values", () => {
      expect(pushScript).toContain("VITE_SERVER_URL");
      expect(pushScript).toMatch(/ENV_VALUES\[PUBLIC_URL\]/);
      expect(pushScript).toMatch(/missing required VITE_\* value/);
      expect(pushScript).toContain("VITE_BRAND_NAME");
      expect(pushScript).toContain("VITE_SUPPORT_EMAIL");
    });

    it("never applies the Secret template and preflights the web image and ports", () => {
      expect(setupScript).toContain('[ "$(basename "$manifest")" = "secret.example.yaml" ] && continue');
      expect(setupScript).toContain("ghcr.io/abhaynix/ai-mock-interview-web:latest");
      expect(setupScript).toMatch(/docker manifest inspect/);
      expect(setupScript).toMatch(/ss -tln/);
      expect(setupScript).not.toContain('kubectl apply -f "$REPO_ROOT/k8s/"');
    });

    it("fails fast in CI with an actionable error and uses the exact web image name", () => {
      expect(workflowText).toContain("Validate web build secrets");
      expect(workflowText).toContain("bash k8s/push-github-secrets.sh .env");
      expect(workflowText).toContain("ghcr.io/abhaynix/ai-mock-interview-web:${{ github.sha }}");
      expect(workflowText).toContain("IMAGE_WEB: ghcr.io/abhaynix/ai-mock-interview-web:${{ github.sha }}");
      expect(workflowText).not.toContain("kubectl apply -f k8s/");
    });
  });

  describe("every workload", () => {
    // Guard against vacuous passes: the loops below must have workloads to check.
    const workloads = () => {
      const found = ofKind("Deployment");
      expect(found.map((w) => w.metadata.name).sort()).toEqual(["backend", "otelcol", "valkey", "web"]);
      return found;
    };

    it("selects its own pods", () => {
      for (const workload of workloads()) {
        expect(isSubset(workload.spec.selector.matchLabels, workload.spec.template.metadata.labels)).toBe(true);
      }
    });

    it("is selected by the Services that point at it", () => {
      expect(ofKind("Service").map((s) => s.metadata.name).sort()).toEqual(
        ["backend-headless", "otelcol", "valkey", "web"],
      );
      for (const service of ofKind("Service")) {
        const matches = workloads().filter((w) => isSubset(service.spec.selector, w.spec.template.metadata.labels));
        expect({ service: service.metadata.name, workloads: matches.length }).toEqual({
          service: service.metadata.name,
          workloads: 1,
        });
      }
    });

    it("references only ConfigMaps, Secrets and volumes that exist", () => {
      const configMaps = new Set(ofKind("ConfigMap").map((c) => c.metadata.name));
      const claims = new Set(ofKind("PersistentVolumeClaim").map((c) => c.metadata.name));
      for (const workload of workloads()) {
        const spec = podSpec(workload);
        for (const c of spec.containers) {
          for (const ref of c.envFrom ?? []) {
            if (ref.configMapRef) expect(configMaps).toContain(ref.configMapRef.name);
            if (ref.secretRef) expect(ref.secretRef.name).toBe(REAL_SECRET);
          }
          for (const mount of c.volumeMounts ?? []) {
            expect(spec.volumes.map((v) => v.name)).toContain(mount.name);
          }
        }
        for (const volume of spec.volumes ?? []) {
          if (volume.configMap) expect(configMaps).toContain(volume.configMap.name);
          if (volume.persistentVolumeClaim) expect(claims).toContain(volume.persistentVolumeClaim.claimName);
        }
      }
    });

    it("sets resource requests and a memory limit on every container", () => {
      for (const workload of workloads()) {
        for (const c of podSpec(workload).containers) {
          expect({ container: c.name, requests: Boolean(c.resources?.requests) }).toEqual({
            container: c.name,
            requests: true,
          });
          expect({ container: c.name, memory: Boolean(c.resources?.limits?.memory) }).toEqual({
            container: c.name,
            memory: true,
          });
        }
      }
    });
  });
});

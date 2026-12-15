# ST2DCE DevOps Project — Data-Processing Service

End-to-end DevOps project built around a **data-processing service (REST API + Redis queue consumer worker)** covering containerization, CI/CD automation, Kubernetes deployment, Infrastructure as Code (Terraform), observability, and incident management.

> **Collaboration & Git Workflow:** See [CONTRIBUTING.md](CONTRIBUTING.md) for our Simplified Git Flow branching strategy (`main` / `develop` / feature branches), Conventional Commits, Pull Request review rules, and zero-secrets policy.

---

## Application Architecture

The application consists of **three cooperating components**:

1. **REST API (`app/src/server.js`, port `3000`)**: Accepts data-processing jobs, enqueues them into Redis, exposes job status/results, `/health`, `/health/live`, and Prometheus `/metrics`, and writes structured JSON logs to `stdout`.
2. **Queue Consumer Worker (`app/src/worker.js`, port `3001`)**: Continuously pops jobs from the Redis queue (`BRPOP`), processes payloads (`text_stats`, `number_stats`, `normalize_records`), persists results back to Redis, emits structured JSON logs to `stdout`, and exposes `/health`, `/health/live`, and `/metrics`.
3. **Redis (`redis:7.4.12-alpine3.22`, port `6379`)**: Serves as both the job queue and the job state/results store (authenticated via Kubernetes `Secret` in cluster deployments).

### API Endpoints

| Method & Path | Description |
| :--- | :--- |
| `GET /health/live` | Liveness probe (process alive) |
| `GET /health` | Readiness/health check including Redis connectivity & queue depth (`503` when Redis is down) |
| `GET /metrics` | Prometheus metrics (`http_requests_total`, `http_request_duration_seconds`, `jobs_submitted_total`, `jobs_queue_depth`, `dependency_up`, …) |
| `GET /api/v1/types` | Lists supported job types |
| `POST /api/v1/jobs` | Enqueues a new job (`202 Accepted`) |
| `GET /api/v1/jobs` | Lists recent jobs and current queue depth |
| `GET /api/v1/jobs/:id` | Retrieves a specific job's status and processed result |

---

## Repository Structure

```text
.
├── .github/
│   ├── workflows/
│   │   └── ci.yml            # CI/CD pipeline (lint, tests, Trivy, Terraform ephemeral env, GHCR push, CD)
│   └── pull_request_template.md
├── app/
│   ├── src/                  # API, queue consumer worker, Redis store, metrics, JSON logger
│   ├── tests/                # Unit and HTTP tests (node:test)
│   ├── eslint.config.js      # ESLint static analysis config
│   ├── package.json
│   └── package-lock.json
├── k8s/                      # Kubernetes manifests (Namespace, ConfigMap, Secret example, Redis, API, Worker)
├── infra/                    # Terraform IaC (kind cluster + namespace/ConfigMap bootstrap)
├── scripts/
│   └── k8s-smoke-test.mjs    # Cross-platform Kubernetes post-deploy verification script
├── monitoring/               # Prometheus, Grafana dashboards, alert rules, Loki (upcoming)
├── docs/                     # Architecture, runbook, incident timeline, postmortem
├── Dockerfile                # Optimized multi-stage, non-root, pinned Node 22 Alpine image
├── .dockerignore
├── docker-compose.yml        # Local 3-component stack (Redis + API + Worker)
├── .env.example              # Environment variable template (no secrets)
├── CONTRIBUTING.md
└── README.md
```

---

## Status & Roadmap

- [x] **R1.** Git repository, Simplified Git Flow (`main` + `develop`), PR template, `.gitignore`
- [x] **App.** Data-processing service (REST API + Redis queue consumer + `/health`, `/metrics`, JSON logs)
- [x] **R2.** CI/CD pipeline (lint, unit tests, npm audit & Trivy fs/image scans, immutable SHA push to GHCR, automated CD)
- [x] **R3.** Optimized multi-stage non-root `Dockerfile` + `.dockerignore` + pinned versions
- [x] **R4.** Kubernetes deployment (API/worker Deployments ≥2 replicas, Services, ConfigMap, generated Secret, probes, limits, rolling update, SHA traceability, hybrid/multi-cloud design)
- [x] **R5.** Terraform IaC in `infra/` (cluster + namespace/ConfigMap bootstrap, validate/plan in CI, ephemeral cluster create & destroy)
- [ ] **R6.** Observability (Prometheus, Grafana dashboard, ≥2 symptom-based alerts, SLO, Loki logs)
- [x] **R7.** Fault injection, incident timeline, blameless postmortem, runbook
- [ ] **R8.** Full architecture diagram & rebuild-from-scratch verification

---

## Prerequisites

- `git`
- `node` >= 22 & `npm`
- `docker` & Docker Compose
- *(For Kubernetes & Terraform workflows)* `kubectl`, `terraform` >= 1.10.5, `kind` >= 0.30.0

---

## How to Run Locally

### Option 1 — Quick stack with Docker Compose

```bash
docker compose up --build
```

Submit a sample job and verify the worker processes it:

```bash
curl http://localhost:3000/health
curl -X POST http://localhost:3000/api/v1/jobs \
  -H "Content-Type: application/json" \
  -d '{"type":"text_stats","payload":{"text":"DevOps automates build test deploy and monitor"}}'
curl http://localhost:3000/api/v1/jobs/<JOB_ID>
curl http://localhost:3000/metrics
```

Stop and clean up:

```bash
docker compose down -v
```

### Option 2 — Run lint and tests natively

```bash
npm --prefix app ci
npm --prefix app run lint
npm --prefix app run test:coverage
```

---

## Terraform Infrastructure (R5)

[`infra/`](infra/) uses Terraform and the `tehcyx/kind` provider to provision a disposable local Kubernetes cluster (`kind`) and bootstrap the `data-processing` namespace and `ConfigMap` directly from [`k8s/`](k8s/). This keeps local and CI setups self-contained with zero cloud account required.

Run the infrastructure locally from PowerShell:

```powershell
terraform -chdir=infra init
terraform -chdir=infra validate
terraform -chdir=infra plan -var="cluster_name=data-processing-local"
terraform -chdir=infra apply -var="cluster_name=data-processing-local"
terraform -chdir=infra output
```

Destroy the cluster cleanly when finished:

```powershell
terraform -chdir=infra destroy -var="cluster_name=data-processing-local"
```

- **Inputs & Outputs**: `cluster_name` and `kind_node_image` are declared in [`infra/variables.tf`](infra/variables.tf); [`infra/outputs.tf`](infra/outputs.tf) exports `cluster_name`, `cluster_context`, `kubeconfig_path`, and `namespace`.
- **State Approach**: Uses Terraform's default local backend (`infra/terraform.tfstate`, ignored by Git) with provider hashes pinned in [`infra/.terraform.lock.hcl`](infra/.terraform.lock.hcl). CI runners and state are short-lived and isolated per run; for a shared or cloud environment, configure an encrypted remote backend with state locking (e.g., S3, GCS, Azure Storage, or HCP Terraform) before applying.

---

## Kubernetes Deployment (R4)

The manifests in [`k8s/`](k8s/) deploy the API and queue worker as separate **two-replica** `Deployment`s with `RollingUpdate` (`maxSurge: 1`, `maxUnavailable: 0`), startup/liveness/readiness probes, CPU/memory `requests` & `limits`, non-root security contexts, Prometheus scrape annotations, and a self-contained Redis `Deployment`/`Service`.

### Deploy to a Kubernetes cluster

1. **Select your cluster context** (for example, the cluster created by Terraform above):

   ```powershell
   $env:KUBECONFIG = (Resolve-Path "infra/.terraform/kubeconfig").Path
   kubectl config current-context
   kubectl apply -f k8s/namespace.yaml
   ```

2. **Create the Redis credential Secret** ([`k8s/data-processing.secret.example.yaml`](k8s/data-processing.secret.example.yaml) is only a placeholder template and must never be committed with real credentials):

   ```powershell
   $bytes = New-Object byte[] 32
   $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
   $rng.GetBytes($bytes)
   $redisPassword = [Convert]::ToBase64String($bytes)
   $rng.Dispose()
   kubectl create secret generic data-processing-secrets `
     --namespace data-processing `
     --from-literal="redis-password=$redisPassword"
   ```

3. **Render the release commit SHA and apply workloads** (never deploy a mutable `latest` tag):

   ```powershell
   $sha = (git rev-parse HEAD).Trim()
   (Get-Content k8s/api.yaml -Raw).Replace("sha-REPLACE_WITH_COMMIT_SHA", "sha-$sha").Replace("value: REPLACE_WITH_COMMIT_SHA", "value: $sha") | kubectl apply -f -
   (Get-Content k8s/worker.yaml -Raw).Replace("sha-REPLACE_WITH_COMMIT_SHA", "sha-$sha").Replace("value: REPLACE_WITH_COMMIT_SHA", "value: $sha") | kubectl apply -f -
   kubectl apply -f k8s/configmap.yaml -f k8s/redis.yaml

   kubectl rollout status -n data-processing deployment/data-processing-redis
   kubectl rollout status -n data-processing deployment/data-processing-api
   kubectl rollout status -n data-processing deployment/data-processing-worker
   ```

4. **Verify health, metrics, and async job execution**:

   ```powershell
   kubectl port-forward -n data-processing service/data-processing-api 18080:80
   # In a second terminal:
   $env:SMOKE_URL = "http://127.0.0.1:18080"
   $env:EXPECTED_VERSION = $sha
   node scripts/k8s-smoke-test.mjs
   ```

5. **Inspect release traceability and roll back if needed** (`revisionHistoryLimit: 10`, with `kubernetes.io/change-cause` recording each commit SHA):

   ```powershell
   kubectl rollout history -n data-processing deployment/data-processing-api
   kubectl rollout history -n data-processing deployment/data-processing-worker
   kubectl rollout undo -n data-processing deployment/data-processing-api
   ```

### Extending to a Hybrid or Multi-Cloud Setup

Because both the API and queue consumer are **stateless** and packaged as a **portable OCI image + standard Kubernetes API manifests**, extending this design to a hybrid or multi-cloud architecture requires **zero application code changes**:

1. **Multi-Cluster Control Plane & Config Overlays**: Promote the same base Kubernetes workloads (probes, resource budgets, rolling-update policy) across on-premise (`k3s`/OpenShift) and managed cloud clusters (AWS EKS, GCP GKE, Azure AKS) using Kustomize overlays or Helm values managed via GitOps (Argo CD / Flux) rather than forking manifests.
2. **Managed, Replicated Data Tier**: Replace the single demo Redis Deployment with a managed, HA Redis service (e.g., AWS ElastiCache, GCP Memorystore, or Redis Enterprise) accessible over private encrypted links so queue and job durability remain independent of pod or cluster lifecycle.
3. **Ingress, DNS & Global Failover**: Front the internal `ClusterIP` API Service with each cluster's Ingress/Gateway controller + TLS (`cert-manager`), and route global traffic via DNS/Anycast health checks probing `/health` (`503` automatically drains unhealthy clusters).
4. **Secrets & Registry Portability**: Synchronize secrets from Vault or cloud Secret Managers via External Secrets Operator / CSI Driver, and replicate the same immutable commit-SHA image digests across registries reachable by every cluster.
5. **Federated Observability**: Scrape the existing `/metrics` endpoints and JSON `stdout` logs in every cluster and forward them to a centralized Prometheus/Thanos + Loki + Grafana stack.

---

## CI/CD Pipeline (GitHub Actions)

Defined in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) and triggered on Pull Requests and pushes to `develop` / `main`:

1. **Lint & Unit Tests** — `npm ci`, ESLint (`src` + `tests`), unit & HTTP tests with coverage (`node --test`), `Hadolint` (`Dockerfile`), Kubernetes YAML syntax validation, and `terraform fmt -check` + `terraform validate`.
2. **Dependency Security Scan** — Blocking `npm audit --omit=dev --audit-level=high` and Trivy filesystem scan (`CRITICAL`/`HIGH`).
3. **Build, Trivy Image Scan & Push**:
   - Builds the hardened multi-stage container image tagged with the **immutable commit SHA** (`ghcr.io/<owner>/<repo>:sha-<commit>`).
   - Runs a blocking Trivy image scan (`CRITICAL`/`HIGH`) and a live multi-container smoke test (`Redis + API + Worker`).
   - Runs the **ephemeral Terraform + Kubernetes verification**: `terraform plan` & `apply` (unique `kind` cluster per run), deploys `k8s/*.yaml` with the built commit-SHA image, verifies `/health`, `/metrics`, and async job completion via `scripts/k8s-smoke-test.mjs`, then runs `terraform destroy` in an `always()` cleanup step.
   - Pushes immutable SHA tags to GHCR on merges to `develop` and `main`.
4. **Automated Deployment (CD)** — Deploys the immutable commit-SHA release into `staging` (`develop`) or `production` (`main`), waits for `kubectl rollout status`, prints `rollout history`, and runs `scripts/k8s-smoke-test.mjs`. Automatically supports **three target modes**:
   - **Remote Cluster**: configure GitHub Environment secrets `KUBE_CONFIG_B64` (and `REDIS_PASSWORD`).
   - **Self-Hosted Local `kind` Cluster**: register a self-hosted runner on the host running `kind` (created with `terraform -chdir=infra apply`) and set repository variable `CD_RUNNER=self-hosted`.
   - **Automatic Fallback**: when neither is configured, provisions a disposable Terraform `kind` cluster on `ubuntu-latest`, verifies the full CD rollout, and destroys it cleanly.

---

## Observability & Monitoring

### Service Level Objective (SLO)

- **SLO:** 99% of HTTP requests to the API succeed (do not return 5xx) over a rolling 30-day window.
- **SLI (Indicator):**
  - `1 - (sum(rate(http_requests_total{status_code=~"5.."}[30d])) / sum(rate(http_requests_total[30d])))`
- **Alerting:**
  - Alerts fire if error rate > 5% for 5 minutes, or if 95th percentile latency > 1s for 5 minutes (see Prometheus alert rules).

### Centralized Logging with Loki

- All logs from API and worker services are aggregated in Loki.
- Access logs and error logs can be queried in Grafana (Explore tab, using the Loki datasource).

#### Example Loki Queries

- **All logs from the API:**
  ```
  {container="api"}
  ```
- **Error logs from the API:**
  ```
  {container="api"} |= "error"
  ```
- **Worker logs containing 'fail':**
  ```
  {container="worker"} |= "fail"
  ```
- **Count of error logs in the last hour:**
  ```
  count_over_time({container="api"} |= "error" [1h])
  ```

For more, see the dashboards and alerting rules in `monitoring/`.

---

## Team & Declarations

### Individual Contributions

*To be completed by each team member before final submission.*

### GenAI Usage Declaration

*To be completed before final submission.*

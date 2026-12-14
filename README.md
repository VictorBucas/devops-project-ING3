# ST2DCE DevOps Project — Data-Processing Service

End-to-end DevOps project built around a **data-processing service (REST API + Redis queue consumer worker)** covering containerization, CI/CD automation, Kubernetes deployment (Helm), Infrastructure as Code (Terraform), observability, and incident management.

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
│   │   ├── ci.yml            # CI/CD pipeline (lint, tests, Trivy, GHCR SHA push, Helm CD)
│   │   └── ephemeral.yml     # Automated ephemeral PR environments (create & destroy)
│   └── pull_request_template.md
├── app/
│   ├── src/                  # API, queue consumer worker, Redis store, metrics, JSON logger
│   ├── tests/                # Unit and HTTP tests (node:test)
│   ├── eslint.config.js      # ESLint static analysis config
│   ├── package.json
│   └── package-lock.json
├── k8s/
│   ├── kind-config.yaml      # Local 2-node kind cluster config with staging/prod NodePorts
│   └── charts/
│       └── data-processing/  # Helm chart (Deployments, Services, ConfigMap, Secret, values)
├── scripts/
│   └── k8s-smoke-test.mjs    # Cross-platform Kubernetes post-deploy verification script
├── Dockerfile                # Optimized multi-stage, non-root, pinned Node 22 Alpine image
├── .dockerignore
├── docker-compose.yml        # Local 3-component stack (Redis + API + Worker)
├── .env.example              # Environment variable template (no secrets)
├── infra/                    # Terraform Infrastructure as Code (upcoming)
├── monitoring/               # Prometheus, Grafana dashboards, alert rules, Loki (upcoming)
├── docs/                     # Architecture, runbook, incident timeline, postmortem
├── CONTRIBUTING.md
└── README.md
```

---

## Status & Roadmap

- [x] **R1.** Git repository, Simplified Git Flow (`main` + `develop`), PR template, `.gitignore`
- [x] **App.** Data-processing service (REST API + Redis queue consumer + `/health`, `/metrics`, JSON logs)
- [x] **R2.** CI/CD pipeline (lint, unit tests, npm audit & Trivy fs/image scans, immutable SHA push to GHCR, automated Helm CD)
- [x] **R3.** Optimized multi-stage non-root `Dockerfile` + `.dockerignore` + pinned versions
- [x] **R4.** Kubernetes Helm chart (Deployment ≥2 replicas, RollingUpdate, probes, limits, ConfigMap, Secret, SHA traceability, hybrid/multi-cloud design)
- [ ] **R5.** Terraform IaC in `infra/` + `terraform validate`/`plan` in CI *(ephemeral PR environments already automated via Helm)*
- [ ] **R6.** Observability (Prometheus, Grafana dashboard, ≥2 symptom-based alerts, SLO, Loki logs)
- [ ] **R7.** Fault injection, incident timeline, blameless postmortem, runbook
- [ ] **R8.** Full architecture diagram & rebuild-from-scratch verification

---

## Prerequisites

- `git`
- `node` >= 22 & `npm`
- `docker` & Docker Compose
- `kind`, `kubectl`, `helm` (for Kubernetes deployment & local CD)
- *(Upcoming for R5)* `terraform`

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

## How to Deploy on Kubernetes (`kind` + Helm)

### 1. Create the local `kind` cluster

```bash
kind create cluster --config k8s/kind-config.yaml
kubectl cluster-info --context kind-st2dce-devops
```

### 2. Deploy `staging` or `production` via Helm

```bash
# Staging (exposed on http://localhost:30080)
helm upgrade --install data-processing k8s/charts/data-processing \
  --namespace staging --create-namespace \
  -f k8s/charts/data-processing/values-staging.yaml \
  --set image.tag=sha-<COMMIT_SHA> \
  --atomic --wait --timeout 5m

# Production (exposed on http://localhost:30090)
helm upgrade --install data-processing k8s/charts/data-processing \
  --namespace production --create-namespace \
  -f k8s/charts/data-processing/values-production.yaml \
  --set image.tag=sha-<COMMIT_SHA> \
  --atomic --wait --timeout 5m
```

### 3. Verify rollout, traceability & rollback

```bash
kubectl -n staging get pods,svc
kubectl -n staging rollout status deployment/data-processing-api
kubectl -n staging rollout history deployment/data-processing-api
curl http://localhost:30080/health

# Rollback to previous release if needed
kubectl -n staging rollout undo deployment/data-processing-api
```

### 4. Destroy

```bash
helm uninstall data-processing -n staging
helm uninstall data-processing -n production
kind delete cluster --name st2dce-devops
```

---

## CI/CD Pipeline & Self-Hosted Local CD (GitHub Actions)

### Continuous Integration & Delivery ([.github/workflows/ci.yml](.github/workflows/ci.yml))
1. **Lint & Unit Tests** — `npm ci`, ESLint (`src` + `tests`), unit/API tests with coverage (`node --test`), `Hadolint` on `Dockerfile`, and `helm lint --strict` + `helm template` on `k8s/charts/data-processing`.
2. **Dependency Security Scan** — Blocking `npm audit --omit=dev --audit-level=high` + Trivy filesystem scan (`CRITICAL`/`HIGH`).
3. **Build, Trivy Image Scan & Push** — Builds the hardened multi-stage container image tagged with the **immutable commit SHA** (`ghcr.io/victorbucas/devops-project-ing3:sha-<commit>`), runs blocking Trivy image scan, executes a live multi-container smoke test, and pushes to GHCR on `develop` / `main`.
4. **Automated Deployment (CD)** — Runs `helm upgrade --install --atomic --wait` using the immutable commit SHA tag into namespace `staging` (`develop`) or `production` (`main`), verifies `kubectl rollout status` & `rollout history`, and runs `scripts/k8s-smoke-test.mjs` against the deployed Kubernetes Service.
   - **Self-Hosted Local `kind` Mode**: Register a GitHub Actions self-hosted runner on the host running `kind` (`Settings → Actions → Runners → New self-hosted runner`) and set repository variable `CD_RUNNER=self-hosted` (`Settings → Secrets and variables → Actions → Variables`).
   - **Automatic Cloud Fallback**: When `CD_RUNNER` is unset, the deploy job automatically runs on `ubuntu-latest` with a temporary `kind` cluster so merges are never blocked while the local workstation is offline.

### Ephemeral PR Environments ([.github/workflows/ephemeral.yml](.github/workflows/ephemeral.yml))
- **PR opened / updated**: Builds the PR image, loads it into `kind`, deploys namespace `pr-<number>` with `values-ephemeral.yaml`, and validates it end-to-end with `scripts/k8s-smoke-test.mjs`.
- **PR closed / merged**: Automatically uninstalls the Helm release and deletes namespace `pr-<number>`.

---

## Extending to a Hybrid or Multi-Cloud Setup (R4)

Because the application is **stateless** (all state lives in Redis) and packaged as a **portable OCI image + parameterized Helm chart**, extending this local `kind` setup to a hybrid or multi-cloud architecture requires **zero application code changes**:

1. **Multi-Cluster Control Plane**: Replace `kind` with managed Kubernetes clusters across providers or on-premise + cloud (e.g., on-prem `k3s` / OpenShift + AWS EKS or GCP GKE), provisioned via modular Terraform backends (`infra/`).
2. **Environment-Specific Helm Values**: Supply one `values-<cluster>.yaml` per target environment (changing `api.service.type` to `ClusterIP` fronted by a cloud `Ingress` / `Gateway API` controller with TLS via `cert-manager`, adjusting replica counts and HPA targets, and switching `redis` from an in-cluster Deployment to managed Redis such as AWS ElastiCache / GCP Memorystore via `ConfigMap` & external `Secret`).
3. **Global Traffic & Failover**: Route external traffic through a global DNS / Anycast load balancer (e.g., Cloudflare, Route 53, or Global Accelerator) probing `/health` across regions; if one cluster loses its datastore (`503 degraded`), traffic automatically shifts to healthy clusters.
4. **Registry & Secrets Portability**: Pull the same immutable SHA image from a replicated OCI registry (GHCR / Artifact Registry / ECR) and replace inline Secrets with External Secrets Operator (ESO) backed by Vault or cloud Secret Managers.
5. **Federated Observability & CD**: Deploy identical Prometheus/Loki agents per cluster pushing to a centralized Thanos/Mimir + Grafana stack, and fan out the CD stage (or switch to Argo CD ApplicationSets) to roll out the same immutable commit SHA across clusters progressively (staging → canary cluster → all production clusters).

---

## Team & Declarations

### Individual Contributions

*To be completed by each team member before final submission.*

### GenAI Usage Declaration

*To be completed before final submission.*

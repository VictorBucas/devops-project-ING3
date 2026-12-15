# ST2DCE DevOps Project — Data-Processing Service

## Purpose

This repository is the end-to-end deliverable of the ST2DCE DevOps project. It takes a small **data-processing service** (a REST API that enqueues jobs + a queue consumer worker + Redis) from source code to a **monitored, reproducible Kubernetes deployment**:

- automated build, test, security scan and deployment with a **GitHub Actions CI/CD pipeline**;
- a hardened **container image** tagged with the commit SHA, deployed on **Kubernetes** (2 replicas, probes, limits, rolling updates);
- **Terraform** code that provisions a disposable Kubernetes cluster (ephemeral environment);
- **observability**: Prometheus metrics, Grafana dashboard, symptom-based alerts, SLO, centralized logs in Loki;
- a documented **incident** (runbook, timeline, blameless postmortem).

The application itself is intentionally simple: the focus is on operations.

> **Collaboration & Git workflow:** see [CONTRIBUTING.md](CONTRIBUTING.md) (Simplified Git Flow `main` / `develop` / topic branches, Conventional Commits, reviewed Pull Requests, zero-secrets policy).

---

## Table of Contents

1. [Architecture](#architecture)
2. [Repository Structure](#repository-structure)
3. [Requirements Coverage](#requirements-coverage)
4. [Prerequisites](#prerequisites)
5. [How to Run (local, Docker Compose)](#how-to-run-local-docker-compose)
6. [How to Deploy (Kubernetes)](#how-to-deploy-kubernetes)
7. [How to Destroy](#how-to-destroy)
8. [CI/CD Pipeline](#cicd-pipeline)
9. [Kubernetes Design](#kubernetes-design)
10. [Infrastructure as Code](#infrastructure-as-code)
11. [Observability & Monitoring](#observability--monitoring)
12. [Incident Management](#incident-management)
13. [Troubleshooting](#troubleshooting)
14. [Team & Declarations](#team--declarations)

---

## Architecture

```mermaid
flowchart LR
    dev["Developer"] -- "PR / push" --> gh["GitHub repository"]
    gh --> ci["GitHub Actions CI/CD<br/>lint, tests, Trivy, build,<br/>terraform plan, ephemeral env"]
    ci -- "image sha-commit" --> ghcr[("GHCR registry")]
    ci -- "terraform apply / destroy" --> tf["Terraform infra/"]
    tf -- "provisions" --> k8s
    ci -- "kubectl apply + rollout" --> k8s

    subgraph k8s["Kubernetes cluster (kind) - namespace data-processing"]
        svc["Service data-processing-api"] --> api["API Deployment<br/>2 replicas :3000"]
        api -- "LPUSH job" --> redis[("Redis :6379<br/>queue + results")]
        worker["Worker Deployment<br/>2 replicas :3001"] -- "BRPOP job / SET result" --> redis
    end

    ghcr -. "pull image" .-> api & worker
    client["Client"] -- "POST /api/v1/jobs<br/>GET /api/v1/jobs/:id" --> svc

    subgraph obs["Observability stack (monitoring/)"]
        prom["Prometheus + alert rules"] --> graf["Grafana dashboard"]
        promtail["Promtail"] --> loki["Loki"] --> graf
    end

    api & worker -. "/metrics" .-> prom
    api & worker -. "JSON stdout logs" .-> promtail
```

| Component | Description |
| :--- | :--- |
| **REST API** (`app/src/server.js`, port `3000`) | Validates and enqueues jobs into Redis, returns job status/results, exposes `/health`, `/health/live`, `/metrics`, writes structured JSON logs to `stdout`. |
| **Queue consumer worker** (`app/src/worker.js`, port `3001`) | Pops jobs from Redis (`BRPOP`), processes them (`text_stats`, `number_stats`, `normalize_records`), stores results back in Redis, exposes `/health`, `/health/live`, `/metrics`. |
| **Redis** (`redis:7.4.12-alpine3.22`, port `6379`) | Job queue **and** job state/result store (password-protected in Kubernetes via a `Secret`). |

Both Node.js components run from the **same container image** and are stateless. More details (sequence diagram, Kubernetes topology, pipeline and observability diagrams): [docs/architecture.md](docs/architecture.md).

### API Endpoints

| Method & Path | Description |
| :--- | :--- |
| `GET /health/live` | Liveness probe (process alive) |
| `GET /health` | Readiness/health check including Redis connectivity & queue depth (`503` when Redis is down) |
| `GET /metrics` | Prometheus metrics (`http_requests_total`, `http_request_duration_seconds`, `jobs_submitted_total`, `jobs_processed_total`, `jobs_queue_depth`, `dependency_up`, …) |
| `GET /api/v1/types` | Lists supported job types |
| `POST /api/v1/jobs` | Enqueues a new job (`202 Accepted`) |
| `GET /api/v1/jobs` | Lists recent jobs and current queue depth |
| `GET /api/v1/jobs/:id` | Retrieves a job's status and processed result |
| `GET /error` | Always returns `500`: test route used to demonstrate the `HighErrorRate` alert |

The worker exposes `GET /health/live`, `GET /health` and `GET /metrics` on port `3001`.

---

## Repository Structure

```text
.
├── .github/
│   ├── workflows/ci.yml        # CI/CD pipeline (lint, tests, scans, image, Terraform ephemeral env, CD)
│   └── pull_request_template.md
├── app/
│   ├── src/                    # API, worker, Redis store, metrics, JSON logger
│   ├── tests/                  # Unit and HTTP tests (node:test)
│   ├── eslint.config.js
│   └── package.json & package-lock.json
├── k8s/                        # Namespace, ConfigMap, Secret template, Redis, API, Worker manifests
├── infra/                      # Terraform: kind cluster + namespace/ConfigMap bootstrap
├── monitoring/                 # Prometheus config & alert rules, Grafana provisioning, Loki & Promtail config
├── docs/                       # architecture.md, runbook.md, incident-timeline.md, postmortem.md
├── scripts/k8s-smoke-test.mjs  # Post-deploy verification (health, version, metrics, async job)
├── Dockerfile                  # Multi-stage, non-root, pinned Node 22 Alpine image
├── .dockerignore
├── docker-compose.yml          # Local stack: Redis + API + Worker + Prometheus + Loki + Promtail + Grafana
├── .env.example                # Environment variable template (no secrets)
├── CONTRIBUTING.md
└── README.md
```

---

## Requirements Coverage

| Requirement | Where |
| :--- | :--- |
| **R1** Git & collaboration | Simplified Git Flow, PR template and reviews ([CONTRIBUTING.md](CONTRIBUTING.md)), [.gitignore](.gitignore), no secrets committed |
| **R2** CI/CD pipeline | [.github/workflows/ci.yml](.github/workflows/ci.yml) — see [CI/CD Pipeline](#cicd-pipeline) |
| **R3** Containerization | [Dockerfile](Dockerfile) (multi-stage, `node` non-root user, pinned base image), [.dockerignore](.dockerignore) |
| **R4** Kubernetes | [k8s/](k8s/) — see [Kubernetes Design](#kubernetes-design) and [Hybrid / Multi-Cloud](#extending-to-a-hybrid-or-multi-cloud-setup) |
| **R5** Infrastructure as Code | [infra/](infra/) — see [Infrastructure as Code](#infrastructure-as-code) |
| **R6** Observability | [monitoring/](monitoring/) — see [Observability & Monitoring](#observability--monitoring) |
| **R7** Incident & postmortem | [docs/incident-timeline.md](docs/incident-timeline.md), [docs/postmortem.md](docs/postmortem.md), [docs/runbook.md](docs/runbook.md) |
| **R8** Documentation | This README + [docs/architecture.md](docs/architecture.md) |

---

## Prerequisites

| Tool | Version (tested) | Needed for |
| :--- | :--- | :--- |
| `git` | any recent | Cloning the repository |
| Docker Engine / Docker Desktop (with Compose v2) | Docker ≥ 24 | Local stack, image build, kind nodes |
| Node.js & npm | Node ≥ 22 | Native tests/lint and the `scripts/k8s-smoke-test.mjs` verification script |
| `terraform` | ≥ 1.6 (CI uses 1.10.5) | Provisioning the kind cluster |
| `kind` | ≥ 0.30.0 | Loading the locally built image into the cluster (`kind load`) |
| `kubectl` | ≥ 1.30 (CI uses 1.32) | Deploying to Kubernetes (also called by Terraform) |

- Commands are given for **bash** (Linux/macOS/Git Bash) and **PowerShell** (Windows). Run them from the **repository root**.
- Free local ports needed: `3000`, `3001`, `3002`, `3100`, `6379`, `9090` (Compose) and `18080` (Kubernetes port-forward).
- No cloud account is required: the Kubernetes cluster is a local `kind` cluster created by Terraform.

```bash
git clone https://github.com/VictorBucas/devops-project-ING3.git
cd devops-project-ING3
```

---

## How to Run (local, Docker Compose)

### 1. Start the full stack (application + observability)

```bash
docker compose up -d --build
docker compose ps        # all services "running", api/worker/redis "healthy"
```

| Service | URL | Notes |
| :--- | :--- | :--- |
| API | http://localhost:3000 | `/health`, `/metrics`, `/api/v1/...` |
| Worker | http://localhost:3001 | `/health`, `/metrics` |
| Prometheus | http://localhost:9090 | *Status > Targets* (`api`, `worker` UP), *Alerts* |
| Grafana | http://localhost:3002 | Login `admin` / `admin` (local demo only). Dashboard **Standard Observability** is provisioned automatically |
| Loki | http://localhost:3100 | Queried through Grafana *Explore* (datasource **Loki**) |

### 2. Submit a job and check it was processed by the worker

bash:

```bash
curl http://localhost:3000/health
curl -X POST http://localhost:3000/api/v1/jobs \
  -H "Content-Type: application/json" \
  -d '{"type":"text_stats","payload":{"text":"DevOps automates build test deploy and monitor"}}'
# copy the returned "id", then:
curl http://localhost:3000/api/v1/jobs/<JOB_ID>     # "status": "completed" + "result"
curl http://localhost:3000/metrics
```

PowerShell:

```powershell
Invoke-RestMethod http://localhost:3000/health
$job = Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/v1/jobs -ContentType 'application/json' `
  -Body '{"type":"text_stats","payload":{"text":"DevOps automates build test deploy and monitor"}}'
Start-Sleep -Seconds 2
(Invoke-RestMethod "http://localhost:3000/api/v1/jobs/$($job.id)").job
```

### 3. (Optional) Trigger the `HighErrorRate` alert

Generate 5xx responses for ~6 minutes, then open http://localhost:9090/alerts (`Pending`, then `Firing` after 5 min) and the Grafana dashboard:

```bash
for i in $(seq 1 400); do curl -s -o /dev/null http://localhost:3000/error; sleep 1; done
```

```powershell
1..400 | ForEach-Object { try { Invoke-WebRequest http://localhost:3000/error -UseBasicParsing | Out-Null } catch {}; Start-Sleep -Seconds 1 }
```

### 4. Run lint and tests natively (no Docker)

```bash
npm --prefix app ci
npm --prefix app run lint
npm --prefix app run test:coverage
```

Stop the local stack with `docker compose down -v` (see [How to Destroy](#how-to-destroy)).

---

## How to Deploy (Kubernetes)

Two ways to deploy: **manually on a local kind cluster provisioned by Terraform** (fully reproducible from scratch, steps below) or **automatically through the CI/CD pipeline** on every push to `develop` / `main` (see [Automated deployment](#automated-deployment-cd)).

### Step 1 — Provision the cluster with Terraform

Creates the kind cluster `data-processing-local` and bootstraps the `data-processing` namespace and ConfigMap:

```bash
terraform -chdir=infra init
terraform -chdir=infra validate
terraform -chdir=infra plan  -var="cluster_name=data-processing-local"
terraform -chdir=infra apply -var="cluster_name=data-processing-local"   # answer "yes"
terraform -chdir=infra output
```

### Step 2 — Point `kubectl` at the new cluster

```bash
export KUBECONFIG="$(terraform -chdir=infra output -raw kubeconfig_path)"
kubectl config current-context      # kind-data-processing-local
kubectl get namespace data-processing
```

```powershell
$env:KUBECONFIG = (terraform -chdir=infra output -raw kubeconfig_path)
kubectl config current-context
kubectl get namespace data-processing
```

### Step 3 — Build the image for the current commit and load it into the cluster

The manifests always reference an **immutable commit-SHA tag**. Building locally makes the deployment independent of registry access (`imagePullPolicy: IfNotPresent` uses the loaded image). Alternatively, skip this step for a commit already pushed to `develop`/`main`: the CI has published `ghcr.io/victorbucas/devops-project-ing3:sha-<commit>`.

```bash
SHA="$(git rev-parse HEAD)"
IMAGE="ghcr.io/victorbucas/devops-project-ing3:sha-${SHA}"
docker build -t "${IMAGE}" --build-arg APP_VERSION="${SHA}" .
kind load docker-image "${IMAGE}" --name data-processing-local
```

```powershell
$sha = (git rev-parse HEAD).Trim()
$image = "ghcr.io/victorbucas/devops-project-ing3:sha-$sha"
docker build -t $image --build-arg APP_VERSION=$sha .
kind load docker-image $image --name data-processing-local
```

### Step 4 — Create the Redis password Secret (never committed)

[`k8s/data-processing.secret.example.yaml`](k8s/data-processing.secret.example.yaml) is only a template; the real Secret is generated at deploy time:

```bash
kubectl create secret generic data-processing-secrets --namespace data-processing \
  --from-literal=redis-password="$(openssl rand -base64 32)"
```

```powershell
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
kubectl create secret generic data-processing-secrets --namespace data-processing `
  --from-literal="redis-password=$([Convert]::ToBase64String($bytes))"
```

### Step 5 — Apply the manifests with the commit SHA and wait for the rollout

```bash
kubectl apply -f k8s/namespace.yaml -f k8s/configmap.yaml -f k8s/redis.yaml
sed "s/REPLACE_WITH_COMMIT_SHA/${SHA}/g" k8s/api.yaml    | kubectl apply -f -
sed "s/REPLACE_WITH_COMMIT_SHA/${SHA}/g" k8s/worker.yaml | kubectl apply -f -

kubectl rollout status -n data-processing deployment/data-processing-redis  --timeout=180s
kubectl rollout status -n data-processing deployment/data-processing-api    --timeout=180s
kubectl rollout status -n data-processing deployment/data-processing-worker --timeout=180s
kubectl get pods -n data-processing    # 1 redis, 2 api, 2 worker pods Running/Ready
```

```powershell
kubectl apply -f k8s/namespace.yaml -f k8s/configmap.yaml -f k8s/redis.yaml
(Get-Content k8s/api.yaml -Raw).Replace("REPLACE_WITH_COMMIT_SHA", $sha)    | kubectl apply -f -
(Get-Content k8s/worker.yaml -Raw).Replace("REPLACE_WITH_COMMIT_SHA", $sha) | kubectl apply -f -

kubectl rollout status -n data-processing deployment/data-processing-redis  --timeout=180s
kubectl rollout status -n data-processing deployment/data-processing-api    --timeout=180s
kubectl rollout status -n data-processing deployment/data-processing-worker --timeout=180s
kubectl get pods -n data-processing
```

### Step 6 — Verify health, version, metrics and asynchronous job processing

```bash
kubectl port-forward -n data-processing service/data-processing-api 18080:80
# in a second terminal (same repository root):
SMOKE_URL=http://127.0.0.1:18080 EXPECTED_VERSION="$(git rev-parse HEAD)" node scripts/k8s-smoke-test.mjs
```

```powershell
kubectl port-forward -n data-processing service/data-processing-api 18080:80
# in a second terminal:
$env:SMOKE_URL = "http://127.0.0.1:18080"; $env:EXPECTED_VERSION = (git rev-parse HEAD).Trim()
node scripts/k8s-smoke-test.mjs
```

The script fails unless `/health` is `ok` with Redis `up`, the deployed version equals the commit SHA, `/metrics` is served and a submitted job reaches `completed`.

### Step 7 — Traceability and rollback

```bash
kubectl rollout history -n data-processing deployment/data-processing-api   # CHANGE-CAUSE = deployed commit SHA
kubectl rollout undo    -n data-processing deployment/data-processing-api   # back to the previous revision
```

### Automated deployment (CD)

On every push to `develop` (→ GitHub Environment `staging`) or `main` (→ `production`), the `Automated Deployment` job applies the same manifests with the pushed commit SHA, waits for `rollout status`, prints the `rollout history` and runs `scripts/k8s-smoke-test.mjs`. The target cluster is selected automatically:

| Mode | How to enable |
| :--- | :--- |
| Remote cluster (cloud/VPS) | Add the Environment secret `KUBE_CONFIG_B64` (base64 kubeconfig) and optionally `REDIS_PASSWORD` |
| Persistent local kind cluster | Register a self-hosted runner on the machine running the cluster from Step 1 and set the repository variable `CD_RUNNER=self-hosted` |
| Default (nothing configured) | A disposable kind cluster is created with Terraform on `ubuntu-latest`, the release is deployed and verified, then the cluster is destroyed |

> [!NOTE]
> **Fork / other GitHub account:** the CI pushes to `ghcr.io/<owner>/<repo>` (lowercase). Replace `ghcr.io/victorbucas/devops-project-ing3` in [k8s/api.yaml](k8s/api.yaml) and [k8s/worker.yaml](k8s/worker.yaml) with your own image name and set the GHCR package visibility to **public** (or add an `imagePullSecret`) so clusters can pull it.

---

## How to Destroy

Destroy everything created above, in this order:

```bash
# 1. Kubernetes workloads (optional: the cluster deletion below removes them too)
kubectl delete namespace data-processing

# 2. Kubernetes cluster provisioned by Terraform (kind nodes, kubeconfig, state resources)
terraform -chdir=infra destroy -var="cluster_name=data-processing-local"   # answer "yes"
kind get clusters          # data-processing-local must no longer be listed

# 3. Local Docker Compose stack, including the Redis/Loki volumes
docker compose down -v

# 4. (Optional) locally built images
docker image rm "ghcr.io/victorbucas/devops-project-ing3:sha-$(git rev-parse HEAD)"
```

On PowerShell, unset the kubeconfig afterwards with `Remove-Item Env:KUBECONFIG` (bash: `unset KUBECONFIG`). Ephemeral clusters created by the CI pipeline are destroyed automatically by the pipeline (`if: always()` cleanup steps).

---

## CI/CD Pipeline

Defined in [.github/workflows/ci.yml](.github/workflows/ci.yml), triggered on Pull Requests and pushes to `develop` / `main` (and manually via `workflow_dispatch`). Every step is **blocking**: a failure stops the pipeline before the image is pushed or deployed.

| Job | Stages |
| :--- | :--- |
| **Lint & Unit Tests** | `npm ci`, ESLint, unit & HTTP tests with coverage (`node --test`), Hadolint (`Dockerfile`), Kubernetes YAML validation, `terraform fmt -check` + `terraform validate` |
| **Dependency Security Scan** | `npm audit --omit=dev --audit-level=high`, Trivy filesystem scan (`CRITICAL`/`HIGH`) |
| **Build, Trivy Image Scan & Push** | Image build tagged `ghcr.io/<owner>/<repo>:sha-<commit>`, Trivy image scan (`CRITICAL`/`HIGH`), multi-container smoke test (Redis + API + Worker), **ephemeral environment**: `terraform plan` + `apply` of a unique kind cluster, deployment of `k8s/*.yaml` with the commit SHA, smoke test, `terraform destroy` (always). On `develop`/`main` pushes: push of the immutable SHA tags to GHCR |
| **Automated Deployment** | Deploys the commit-SHA release to `staging` (`develop`) or `production` (`main`), see [Automated deployment](#automated-deployment-cd) |

---

## Kubernetes Design

The manifests in [k8s/](k8s/) deploy:

- `Namespace` `data-processing`, `ConfigMap` `data-processing-config`, `Secret` `data-processing-secrets` (generated at deploy time);
- API and worker as separate **two-replica** `Deployment`s with `RollingUpdate` (`maxSurge: 1`, `maxUnavailable: 0`), startup + liveness (`/health/live`) + readiness (`/health`) probes, CPU/memory `requests` & `limits`, non-root `securityContext` (all capabilities dropped, `RuntimeDefault` seccomp), Prometheus scrape annotations;
- a password-protected Redis `Deployment` and `ClusterIP` `Service`s.

**Traceability:** the image tag is the full commit SHA, `APP_VERSION` (returned by `/health`) is the same SHA, and the `kubernetes.io/change-cause` annotation records it, so `kubectl rollout history` (`revisionHistoryLimit: 10`) maps every revision to a commit and `kubectl rollout undo` restores a previous one.

### Extending to a Hybrid or Multi-Cloud Setup

Because both the API and queue consumer are **stateless** and packaged as a **portable OCI image + standard Kubernetes API manifests**, extending this design to a hybrid or multi-cloud architecture requires **no application code changes**:

1. **Multi-cluster delivery & config overlays**: promote the same base workloads (probes, resource budgets, rolling-update policy) to on-premise (`k3s`/OpenShift) and managed clusters (EKS, GKE, AKS) with Kustomize overlays or Helm values driven by GitOps (Argo CD / Flux) instead of forking manifests. The Terraform layer gets one module per provider (kind locally, `aws_eks_cluster`, `google_container_cluster`, …) behind the same outputs.
2. **Managed, replicated data tier**: replace the single demo Redis with a managed HA Redis (ElastiCache, Memorystore, Azure Cache, Redis Enterprise active-active) reachable over private encrypted links, so queue and job durability are independent of a pod or cluster.
3. **Ingress, DNS & global failover**: expose the API `Service` through each cluster's Ingress/Gateway with TLS (`cert-manager`) and route global traffic with DNS/Anycast health checks on `/health` (`503` automatically drains an unhealthy cluster).
4. **Secrets & registry portability**: synchronize secrets from Vault or the cloud secret managers with External Secrets Operator, and replicate the same immutable commit-SHA images to registries reachable by every cluster.
5. **Federated observability**: scrape the same `/metrics` endpoints and collect the JSON `stdout` logs in every cluster, and forward them to a central Prometheus/Thanos (or Mimir) + Loki + Grafana stack, with a `cluster` label on every series.

---

## Infrastructure as Code

[infra/](infra/) uses Terraform with the pinned `tehcyx/kind` provider (`0.13.0`, hashes in [.terraform.lock.hcl](infra/.terraform.lock.hcl)):

- `kind_cluster.ephemeral` creates a kind cluster (`kindest/node:v1.32.0`) and writes its kubeconfig to `infra/.terraform/kubeconfig` (git-ignored, treat as sensitive);
- `terraform_data.bootstrap` applies `k8s/namespace.yaml` and `k8s/configmap.yaml` with `kubectl`.

| Variables ([variables.tf](infra/variables.tf)) | Outputs ([outputs.tf](infra/outputs.tf)) |
| :--- | :--- |
| `cluster_name` (default `data-processing-ci`, DNS-compatible), `kind_node_image` (default `kindest/node:v1.32.0`) | `cluster_name`, `cluster_context`, `kubeconfig_path`, `namespace` |

**State approach:** Terraform's default **local backend** (`infra/terraform.tfstate`, git-ignored, never committed). In CI, each run has its own runner, state and uniquely named cluster (`ci-<run_id>-<attempt>`), destroyed at the end of the run — this is the **ephemeral environment** created and destroyed automatically. For a shared or cloud environment, an encrypted remote backend with state locking (S3 + DynamoDB, GCS, Azure Storage or HCP Terraform) would be configured in a `backend` block before applying.

---

## Observability & Monitoring

The observability stack is defined in [docker-compose.yml](docker-compose.yml) and [monitoring/](monitoring/) and starts with `docker compose up -d --build` (see [How to Run](#how-to-run-local-docker-compose)).

| File | Purpose |
| :--- | :--- |
| [monitoring/prometheus.yml](monitoring/prometheus.yml) | Scrapes `api:3000/metrics` and `worker:3001/metrics` every 15 s |
| [monitoring/alert.rules.yml](monitoring/alert.rules.yml) | Alert rules (below) |
| [monitoring/grafana-provisioning/](monitoring/grafana-provisioning/) | Prometheus & Loki datasources + **Standard Observability** dashboard (5xx rate, p95 latency, API error logs) |
| [monitoring/loki-config.yml](monitoring/loki-config.yml) | Single-binary Loki, filesystem storage, 7-day retention |
| [monitoring/promtail-config.yml](monitoring/promtail-config.yml) | Collects the JSON `stdout` logs of the `api` and `worker` containers (Docker label `logging=promtail`) and labels them `container` and `level` |

In Kubernetes, the pods carry `prometheus.io/scrape|path|port` annotations so an in-cluster Prometheus (e.g. kube-prometheus-stack) and a Promtail/Alloy DaemonSet can collect the same metrics and logs.

### Service Level Objective (SLO)

- **SLI:** proportion of API HTTP requests that do not return a 5xx.
- **SLO:** **99 %** over a rolling 30-day window (error budget: 1 % of requests).

```promql
1 - (
  sum(rate(http_requests_total{job="api", status_code=~"5.."}[30d]))
  /
  sum(rate(http_requests_total{job="api"}[30d]))
)
```

### Alerts (symptom-based)

| Alert | Expression (summary) | For | Severity |
| :--- | :--- | :--- | :--- |
| `HighErrorRate` | API 5xx requests / all API requests > 5 % | 5 min | critical |
| `HighLatency` | API p95 of `http_request_duration_seconds` > 1 s | 5 min | warning |

Alerts are visible on http://localhost:9090/alerts. Demo: [Trigger the HighErrorRate alert](#3-optional-trigger-the-higherrorrate-alert).

### Centralized logging with Loki — example queries

Open Grafana → *Explore* → datasource **Loki**:

| Goal | LogQL |
| :--- | :--- |
| All API logs | `{container="api"}` |
| Error-level logs of API and worker | `{container=~"api\|worker", level="error"}` |
| API requests that returned a 5xx | `{container="api"} \| json \| statusCode >= 500` |
| Slow API requests (> 500 ms) | `{container="api"} \| json \| durationMs > 500` |
| Jobs processed by the worker | `{container="worker"} \|= "Processing job completed"` |
| Redis connectivity problems | `{container=~"api\|worker"} \|= "Redis client error"` |
| Log volume per component (last 5 min) | `sum by (container) (count_over_time({container=~"api\|worker"}[5m]))` |

(In LogQL, type `|` instead of `\|`, which is only escaped for the Markdown table.)

---

## Incident Management

- [docs/runbook.md](docs/runbook.md) — procedures for two likely failures: **Redis unavailable** and **API crash loop / failed rollout**.
- [docs/incident-timeline.md](docs/incident-timeline.md) — executed fault injection (Redis scaled to zero) through detect → mitigate → fix → verify → all-clear, with UTC timestamps.
- [docs/postmortem.md](docs/postmortem.md) — blameless postmortem with timeline, 5 Whys root cause and corrective actions (owner + deadline).

---

## Troubleshooting

| Symptom | Fix |
| :--- | :--- |
| `port is already allocated` on `docker compose up` | Free the port listed in [Prerequisites](#prerequisites) or stop the conflicting container |
| `terraform apply` fails with *node(s) already exist for a cluster with the name* | A cluster with that name already exists: `kind delete cluster --name data-processing-local`, then re-apply |
| Terraform wants to create a cluster that you deleted manually | Stale local state: run `terraform -chdir=infra destroy -var="cluster_name=data-processing-local"` (or `terraform -chdir=infra state rm kind_cluster.ephemeral terraform_data.bootstrap`) |
| Pods in `ErrImagePull` / `ImagePullBackOff` | The image for this SHA is not in the cluster: redo [Step 3](#step-3--build-the-image-for-the-current-commit-and-load-it-into-the-cluster) with the same `SHA`, then `kubectl rollout restart` the deployments |
| Pods in `CreateContainerConfigError` | The Secret is missing: redo [Step 4](#step-4--create-the-redis-password-secret-never-committed) |
| `secret "data-processing-secrets" already exists` | Already created: continue, or `kubectl delete secret data-processing-secrets -n data-processing` and recreate |
| No logs in Loki | Check `docker compose logs promtail`; Promtail needs access to the Docker socket (`/var/run/docker.sock`) |

---

## Team & Declarations

### Individual Contributions

*To be completed by each team member before final submission (one paragraph per member).*

### GenAI Usage Declaration

*To be completed before final submission.*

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
├── k8s/                      # Kubernetes namespace, API, worker, Redis and config manifests
├── infra/                    # Terraform-managed kind cluster, namespace and outputs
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
- [x] **R4.** Kubernetes deployment (API/worker Deployments, Services, ConfigMap, generated Secret, probes, limits, ≥2 replicas)
- [x] **R5.** Terraform IaC for the cluster/namespace + CI plan, ephemeral deploy and destroy
- [ ] **R6.** Observability (Prometheus, Grafana dashboard, ≥2 symptom-based alerts, SLO, Loki logs)
- [ ] **R7.** Fault injection, incident timeline, blameless postmortem, runbook
- [ ] **R8.** Full architecture diagram & rebuild-from-scratch verification

---

## Prerequisites

- `git`
- `node` >= 22 & `npm`
- `docker` & Docker Compose
- *(For Kubernetes/Terraform workflows)* `kubectl`, `terraform` >= 1.10.5, `kind` >= 0.30.0, Docker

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

1. **Lint & Unit Tests** — `npm ci`, ESLint (`src` + `tests`), unit & HTTP tests with coverage (`node --test`), and Dockerfile linting (`Hadolint`).
2. **Dependency Security Scan** — `npm audit --omit=dev --audit-level=high` + Trivy filesystem scan (`CRITICAL`/`HIGH` blocking).
3. **Build, Trivy Image Scan & Smoke Test** — Builds the multi-stage container image tagged with the **immutable commit SHA** (`ghcr.io/<owner>/<repo>:sha-<commit>`), runs a blocking Trivy image scan, and executes a live multi-container integration smoke test (`Redis + API + Worker`).
4. **Ephemeral Kubernetes Verification** — Runs Terraform format, validation, and plan; creates a unique kind cluster, deploys and verifies the commit-SHA image, then destroys the cluster even if verification fails. On `develop`/`main` pushes, the verified image is then pushed to GHCR.
5. **Automated Deployment** — Deploys the immutable commit-SHA image to `staging` (`develop`) or `production` (`main`) when `KUBE_CONFIG_B64` and `REDIS_PASSWORD` are configured for that GitHub environment. It applies the manifests, updates both app Deployments to the commit image, waits for rollouts, and prints rollout history.

---

## Kubernetes Deployment (R4)

The manifests in [`k8s/`](k8s/) deploy the API and queue worker as separate two-replica Deployments, an internal Service for each, and a single Redis Deployment/Service for a small demonstration environment. The API Service is `ClusterIP`; use port-forwarding for local verification. Redis is included to make the example self-contained, not as a production data tier.

### Deploy to a Kubernetes cluster

1. **Prepare the cluster and tools.** Install `kubectl`, select the target cluster/context, and ensure it can pull the image from GHCR. If the GHCR package is private, create an `imagePullSecret` in the `data-processing` namespace and add its name under `imagePullSecrets` in both app pod specs.

   ```powershell
   kubectl config current-context
   kubectl apply -f k8s/namespace.yaml
   ```

2. **Create the Redis credential.** [`k8s/data-processing.secret.example.yaml`](k8s/data-processing.secret.example.yaml) shows the required Secret shape; it contains only a placeholder and must not be applied as-is. Generate a value locally and create the cluster Secret with `kubectl` instead. This keeps credential values out of the repository; Kubernetes Secret data is base64-encoded, not encrypted by default, so enable encryption at rest and restrict RBAC access in real clusters.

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

   Keep the generated value in a password manager. CI creates/updates this same Secret from the `REDIS_PASSWORD` secret configured on each GitHub `staging` and `production` environment.

3. **Set the release image and version.** CI replaces the example image tag and `APP_VERSION` in both app Deployments with the full commit SHA. For a manual release, replace `sha-REPLACE_WITH_COMMIT_SHA` in each image reference and `REPLACE_WITH_COMMIT_SHA` in each `APP_VERSION` value in `k8s/api.yaml` and `k8s/worker.yaml` with the full commit SHA that was built and pushed to GHCR. Never deploy a mutable `latest` tag.

4. **Apply the app configuration and workloads.**

   ```powershell
   kubectl apply -f k8s/configmap.yaml
   kubectl apply -f k8s/redis.yaml
   kubectl apply -f k8s/api.yaml
   kubectl apply -f k8s/worker.yaml
   kubectl rollout status -n data-processing deployment/data-processing-redis
   kubectl rollout status -n data-processing deployment/data-processing-api
   kubectl rollout status -n data-processing deployment/data-processing-worker
   ```

5. **Verify health and submit a job.** Forward the internal API Service to your machine, then use the existing health and job endpoints.

   ```powershell
   kubectl port-forward -n data-processing service/data-processing-api 3000:80
   ```

   In another terminal:

   ```powershell
   Invoke-RestMethod http://localhost:3000/health
   Invoke-RestMethod -Method Post http://localhost:3000/api/v1/jobs `
     -ContentType 'application/json' `
     -Body '{"type":"text_stats","payload":{"text":"Kubernetes deployment check"}}'
   kubectl get deployments,services -n data-processing
   ```

6. **Inspect a release and roll it back if needed.** The immutable image tag contains the source commit SHA; `APP_VERSION` in the image is built from that same SHA. Each Deployment retains up to 10 revisions.

   ```powershell
   kubectl rollout history -n data-processing deployment/data-processing-api
   kubectl rollout history -n data-processing deployment/data-processing-api --revision=2
   kubectl rollout undo -n data-processing deployment/data-processing-api
   ```

   Check the worker history/rollback the same way. To verify the currently running image, use `kubectl get deployment -n data-processing data-processing-api -o jsonpath="{.spec.template.spec.containers[0].image}"`.

### Extending to hybrid or multi-cloud

These are standard Kubernetes API resources, so the app Deployments, probes, resource budgets, and rolling-update policy can be promoted across conformant clusters with Kustomize or Helm and a GitOps controller such as Argo CD or Flux. Keep a common base and put per-cluster differences (replica counts, resource sizing, hostnames, storage classes, and registry settings) in environment overlays rather than forking manifests.

For a hybrid or multi-cloud production design, use a managed Redis-compatible service or a supported replicated data tier instead of this single, ephemeral Redis Deployment; provide private, encrypted connectivity from each cluster and keep queue/data durability independent of pod lifecycle. Use each cloud's ingress/load-balancer and workload-identity integration, while keeping external DNS, TLS, observability, and policy consistent. Store secrets in a managed secret service and synchronize them into each cluster through an approved CSI/external-secrets integration. Publish the same immutable, signed image digest to registries reachable by every cluster, and let GitOps or a controlled deployment pipeline promote the identical release while retaining per-cluster rollout history.

## Terraform Infrastructure (R5)

[`infra/`](infra/) uses Terraform and the `tehcyx/kind` provider to create a disposable local Kubernetes cluster. Terraform also bootstraps the `data-processing` namespace and its ConfigMap from the Kubernetes manifests. This keeps the CI example self-contained: it needs Docker, Terraform, `kind`, and `kubectl`, but no cloud account or paid cluster.

Run the infrastructure locally from PowerShell:

```powershell
terraform -chdir=infra init
terraform -chdir=infra validate
terraform -chdir=infra plan -var="cluster_name=data-processing-local"
terraform -chdir=infra apply -var="cluster_name=data-processing-local"
terraform -chdir=infra output
terraform -chdir=infra destroy -var="cluster_name=data-processing-local"
```

The `cluster_name` and `kind_node_image` inputs are declared in `infra/variables.tf`; outputs provide the cluster name, kubectl context, kubeconfig path, and namespace. The generated kubeconfig contains cluster credentials, so keep it private.

CI runs `terraform fmt -check`, `terraform validate`, and `terraform plan`, applies the plan, loads the just-built image into the kind nodes, deploys the Kubernetes manifests, verifies API health and job processing, and runs `terraform destroy` in an always-run cleanup step. The cluster name is unique to each workflow attempt. A fallback `kind delete cluster` handles a cluster left behind if Terraform fails before recording it in state.

State uses Terraform's default local backend: `infra/terraform.tfstate`, with provider selections pinned in the committed `infra/.terraform.lock.hcl`. State and kubeconfig are ignored by Git and must not be committed. CI's runner and state are short-lived and isolated per run. For a shared or long-lived cloud environment, configure an encrypted remote backend with locking (for example, Azure Storage or an S3-compatible backend) before applying; Terraform state can contain credentials and should be access-controlled.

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

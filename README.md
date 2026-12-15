# ST2DCE DevOps Project — Data-Processing Service

End-to-end DevOps project built around a **data-processing service (REST API + Redis queue consumer worker)** covering containerization, CI/CD automation, Infrastructure as Code (Terraform), Kubernetes deployment, observability, and incident management.

> **Collaboration & Git Workflow:** See [CONTRIBUTING.md](CONTRIBUTING.md) for our Simplified Git Flow branching strategy (`main` / `develop` / feature branches), Conventional Commits, Pull Request review rules, and zero-secrets policy.

---

## Application Architecture

The application consists of **three cooperating components**:

1. **REST API (`app/src/server.js`, port `3000`)**: Accepts data-processing jobs, enqueues them into Redis, exposes job status/results, `/health`, `/health/live`, and Prometheus `/metrics`, and writes structured JSON logs to `stdout`.
2. **Queue Consumer Worker (`app/src/worker.js`, port `3001`)**: Continuously pops jobs from the Redis queue (`BRPOP`), processes payloads (`text_stats`, `number_stats`, `normalize_records`), persists results back to Redis, emits structured JSON logs to `stdout`, and exposes `/health`, `/health/live`, and `/metrics`.
3. **Redis (`redis:7.4.12-alpine3.22`, port `6379`)**: Serves as both the job queue and the job state/results store.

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
│   │   └── ci.yml            # GitHub Actions CI/CD pipeline
│   └── pull_request_template.md
├── app/
│   ├── src/                  # API, queue consumer worker, Redis store, metrics, JSON logger
│   ├── tests/                # Unit and HTTP tests (node:test)
│   ├── eslint.config.js      # ESLint static analysis config
│   ├── package.json
│   └── package-lock.json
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
- [x] **R2.** CI/CD pipeline (lint, unit tests, npm audit & Trivy fs/image scans, immutable SHA push to GHCR, automated deploy)
- [x] **R3.** Optimized multi-stage non-root `Dockerfile` + `.dockerignore` + pinned versions
- [x] **R4.** Kubernetes deployment (API/worker Deployments, Services, ConfigMap, generated Secret, probes, limits, ≥2 replicas)
- [x] **R5.** Terraform IaC for the cluster/namespace + CI plan, ephemeral deploy and destroy
- [ ] **R6.** Observability (Prometheus, Grafana dashboard, ≥2 symptom-based alerts, SLO, Loki logs)
- [ ] **R7.** Fault injection, incident timeline, blameless postmortem, runbook
- [ ] **R8.** Full architecture diagram, rebuild-from-scratch verification, hybrid/multi-cloud design

---

## Prerequisites

- `git`
- `node` >= 22 & `npm`
- `docker` & Docker Compose
- *(For Kubernetes/Terraform workflows)* `kubectl`, `terraform` >= 1.10.5, `kind` >= 0.30.0, Docker

---

## How to Run Locally

### Option 1 — Full stack with Docker Compose (recommended)

```bash
docker compose up --build
```

Submit a sample job and verify the worker processes it:

```bash
# 1. Check health
curl http://localhost:3000/health

# 2. Submit a job
curl -X POST http://localhost:3000/api/v1/jobs \
  -H "Content-Type: application/json" \
  -d '{"type":"text_stats","payload":{"text":"DevOps automates build test deploy and monitor"}}'

# 3. Inspect job result (replace <JOB_ID>)
curl http://localhost:3000/api/v1/jobs/<JOB_ID>

# 4. Inspect Prometheus metrics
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

## CI/CD Pipeline (GitHub Actions)

Defined in [.github/workflows/ci.yml](.github/workflows/ci.yml) and triggered on Pull Requests and pushes to `develop` / `main`:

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

## Team & Declarations

### Individual Contributions

*To be completed by each team member before final submission.*

### GenAI Usage Declaration

*To be completed before final submission.*

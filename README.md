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
├── k8s/                      # Kubernetes manifests / Helm chart (upcoming)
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
- [x] **R2.** CI/CD pipeline (lint, unit tests, npm audit & Trivy fs/image scans, immutable SHA push to GHCR, automated deploy)
- [x] **R3.** Optimized multi-stage non-root `Dockerfile` + `.dockerignore` + pinned versions
- [x] **R4.** Kubernetes deployment (Deployment, Service, ConfigMap, Secret, probes, limits, ≥2 replicas)
- [x] **R5.** Terraform IaC in `infra/` + ephemeral environment automation
- [ ] **R6.** Observability (Prometheus, Grafana dashboard, ≥2 symptom-based alerts, SLO, Loki logs)
- [ ] **R7.** Fault injection, incident timeline, blameless postmortem, runbook
- [ ] **R8.** Full architecture diagram, rebuild-from-scratch verification, hybrid/multi-cloud design

---

## Prerequisites

- `git`
- `node` >= 22 & `npm`
- `docker` & Docker Compose
- *(Upcoming for R4/R5)* `kubectl`, `helm`, `terraform`, `kind`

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
3. **Build, Trivy Image Scan & Push** — Builds the multi-stage container image tagged with the **immutable commit SHA** (`ghcr.io/<owner>/<repo>:sha-<commit>`), runs a blocking Trivy image scan, executes a live multi-container integration smoke test (`Redis + API + Worker`), and pushes to GHCR on `develop`/`main`.
4. **Automated Deployment** — Pulls and deploys the immutable commit-SHA image to `staging` (`develop`) or `production` (`main`), automatically switching to `kubectl` rollout once `k8s/` manifests and `KUBE_CONFIG_B64` secret are configured.

---

## Team & Declarations

### Individual Contributions

*To be completed by each team member before final submission.*

### GenAI Usage Declaration

*To be completed before final submission.*

# Architecture

This document details the architecture of the **data-processing service** and of the DevOps toolchain around it. The [README](../README.md) contains the condensed version and the step-by-step rebuild instructions.

## 1. Application components

| Component | Source / image | Port | Role |
| :--- | :--- | :--- | :--- |
| REST API | `app/src/server.js` (`ghcr.io/victorbucas/devops-project-ing3:sha-<commit>`) | `3000` | Validates and enqueues jobs, exposes job status/results, `/health`, `/health/live`, `/metrics` |
| Queue consumer worker | `app/src/worker.js` (same image, `node src/worker.js`) | `3001` | `BRPOP`s jobs from Redis, processes them (`text_stats`, `number_stats`, `normalize_records`), stores results, exposes `/health`, `/health/live`, `/metrics` |
| Redis | `redis:7.4.12-alpine3.22` | `6379` | Job queue (`jobs:queue` list) **and** job state/result store (`job:<id>` JSON values, TTL 24 h) |

Both Node.js processes are **stateless** (all state lives in Redis), write **structured JSON logs** (pino) to `stdout`, and expose Prometheus metrics (`http_requests_total`, `http_request_duration_seconds`, `jobs_submitted_total`, `jobs_processed_total`, `job_processing_duration_seconds`, `jobs_queue_depth`, `worker_active_jobs`, `dependency_up`).

```mermaid
sequenceDiagram
    participant C as Client
    participant A as API (:3000)
    participant R as Redis
    participant W as Worker (:3001)
    C->>A: POST /api/v1/jobs {type, payload}
    A->>R: SET job:<id> {status: queued} EX 86400 + LPUSH jobs:queue
    A-->>C: 202 Accepted {id}
    W->>R: BRPOP jobs:queue
    W->>W: process payload
    W->>R: SET job:<id> {status: completed, result}
    C->>A: GET /api/v1/jobs/<id>
    A->>R: GET job:<id>
    A-->>C: 200 {job: {status, result}}
```

## 2. Kubernetes deployment (`k8s/`)

```mermaid
flowchart LR
    subgraph cluster["kind cluster (provisioned by Terraform - infra/)"]
        subgraph ns["Namespace data-processing"]
            cm["ConfigMap data-processing-config"]
            sec["Secret data-processing-secrets (created at deploy time)"]
            svcapi["Service data-processing-api :80"] --> api1["API pod"] & api2["API pod"]
            svcw["Service data-processing-worker :3001"] --> w1["Worker pod"] & w2["Worker pod"]
            api1 & api2 & w1 & w2 --> svcr["Service data-processing-redis :6379"] --> redis["Redis pod"]
            cm -.-> api1 & w1
            sec -.-> api1 & w1 & redis
        end
    end
    user["kubectl port-forward / Ingress"] --> svcapi
```

- API and worker: `Deployment` with **2 replicas**, `RollingUpdate` (`maxSurge: 1`, `maxUnavailable: 0`), startup / liveness (`/health/live`) / readiness (`/health`, returns `503` when Redis is down) probes, CPU & memory requests/limits, non-root `securityContext`, Prometheus scrape annotations.
- Traceability: the image tag is the full commit SHA (`sha-<commit>`), `APP_VERSION` (returned by `/health`) is the same SHA, and `kubernetes.io/change-cause` records it so `kubectl rollout history` lists one revision per commit (`revisionHistoryLimit: 10`).
- The Redis password is never committed: it is generated (or read from a GitHub Environment secret) and injected with `kubectl create secret` at deploy time.

## 3. CI/CD pipeline (`.github/workflows/ci.yml`)

```mermaid
flowchart LR
    pr["PR / push develop, main"] --> lint["Lint & Unit Tests<br/>ESLint, node --test, Hadolint,<br/>YAML check, terraform fmt/validate"]
    pr --> sec["Dependency Security Scan<br/>npm audit + Trivy fs"]
    lint & sec --> build["Build, Trivy Image Scan & Push<br/>image sha-commit, Trivy image,<br/>compose smoke test,<br/>terraform plan/apply ephemeral kind,<br/>deploy + smoke test, terraform destroy,<br/>push to GHCR (develop/main only)"]
    build --> deploy["Automated Deployment<br/>staging (develop) / production (main)<br/>rollout status + history + smoke test"]
```

Every stage is blocking: a failed test, lint, `npm audit` (high), Trivy (CRITICAL/HIGH), Terraform check or smoke test fails the pipeline and prevents the push and the deployment.

## 4. Infrastructure as Code (`infra/`)

- Provider `tehcyx/kind` `0.13.0` (pinned, hashes in `.terraform.lock.hcl`) creates a kind cluster (`kindest/node:v1.32.0`) and writes its kubeconfig to `infra/.terraform/kubeconfig` (git-ignored).
- A `terraform_data` resource bootstraps the `data-processing` namespace and the `ConfigMap` from `k8s/`.
- Variables: `cluster_name`, `kind_node_image`. Outputs: `cluster_name`, `cluster_context`, `kubeconfig_path`, `namespace`.
- State: local backend (`infra/terraform.tfstate`, git-ignored). Each CI run has its own runner, state and uniquely named cluster (`ci-<run_id>-<attempt>`), destroyed in an `always()` step: this is the **ephemeral environment**. For a shared/cloud environment, a remote backend with locking (S3 + DynamoDB, GCS, Azure Storage, HCP Terraform) would be configured instead.

## 5. Observability (`monitoring/`, Docker Compose)

```mermaid
flowchart LR
    api["API /metrics"] --> prom["Prometheus :9090<br/>alert.rules.yml"]
    worker["Worker /metrics"] --> prom
    api -- "JSON stdout" --> promtail["Promtail<br/>(Docker socket)"]
    worker -- "JSON stdout" --> promtail
    promtail --> loki["Loki :3100"]
    prom --> grafana["Grafana :3002<br/>Standard Observability dashboard"]
    loki --> grafana
```

- **Alerts** (symptom-based): `HighErrorRate` (API 5xx ratio > 5 % for 5 min) and `HighLatency` (API p95 > 1 s for 5 min). They are visible in the Prometheus *Alerts* page and on the Grafana dashboard.
- **SLO**: 99 % of API requests do not return a 5xx over a rolling 30-day window (error budget: 1 %).
- **Logs**: Promtail discovers the containers labelled `logging=promtail`, adds the labels `container` (`api` / `worker`) and `level`, and pushes the JSON lines to Loki.
- In Kubernetes, pods carry `prometheus.io/*` scrape annotations so the same metrics can be scraped by an in-cluster Prometheus (e.g. kube-prometheus-stack) and logs collected by a Promtail/Alloy DaemonSet.

## 6. Hybrid / multi-cloud extension

See the README section *Extending to a Hybrid or Multi-Cloud Setup*.

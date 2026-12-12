# ST2DCE DevOps Project

End-to-end DevOps project covering application containerization, CI/CD automation, Infrastructure as Code (Terraform), Kubernetes deployment, observability (metrics, alerts, centralized logs), and incident management.

> **Collaboration & Git Workflow:** See [CONTRIBUTING.md](CONTRIBUTING.md) for our Simplified Git Flow branching strategy (`main` / `develop` / feature branches), Conventional Commits, Pull Request review rules, and zero-secrets policy.

---

## Repository Structure

```text
.
├── .github/
│   ├── workflows/            # GitHub Actions CI/CD pipelines
│   └── pull_request_template.md
├── app/                      # Application source code (/health, /metrics, JSON logs)
├── k8s/                      # Kubernetes manifests / Helm chart
├── infra/                    # Terraform Infrastructure as Code
├── monitoring/               # Prometheus, Grafana dashboards, alert rules, Loki config
├── docs/
│   ├── architecture.md       # System & hybrid/multi-cloud architecture
│   ├── runbook.md            # Operational runbook (failure scenarios)
│   ├── incident-timeline.md  # Documented incident timeline
│   └── postmortem.md         # Blameless postmortem (5 Whys & action items)
├── CONTRIBUTING.md           # Branching strategy & contribution guide
└── README.md
```

---

## Status & Roadmap

- [x] **R1.** Git repository, branching strategy (`main` + `develop`), PR template, `.gitignore`
- [ ] **App.** Core two-component application (`/health`, `/metrics`, JSON stdout logs)
- [ ] **R2.** CI/CD pipeline (build, test, lint, Trivy scan, immutable SHA image push, automated deploy)
- [ ] **R3.** Optimized non-root `Dockerfile` + `.dockerignore`
- [ ] **R4.** Kubernetes deployment (Deployment, Service, ConfigMap, Secret, probes, limits, ≥2 replicas)
- [ ] **R5.** Terraform IaC in `infra/` + ephemeral environment automation
- [ ] **R6.** Observability (Prometheus, Grafana dashboard, ≥2 symptom-based alerts, SLO, Loki logs)
- [ ] **R7.** Fault injection, incident timeline, blameless postmortem, runbook
- [ ] **R8.** Full architecture diagram, rebuild-from-scratch verification, hybrid/multi-cloud design

---

## Prerequisites

*To be finalized once the application and target infrastructure are implemented.*

- `git`
- `docker`
- `kubectl` & `helm`
- `terraform`
- `kind` (for local Kubernetes development)

---

## How to Run, Deploy & Destroy

*Step-by-step instructions to rebuild the entire stack from scratch will be documented here as each component is completed.*

---

## Team & Declarations

### Individual Contributions

*To be completed by each team member before final submission.*

### GenAI Usage Declaration

*To be completed before final submission.*

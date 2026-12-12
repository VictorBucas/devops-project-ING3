# Contributing & Git Workflow

This repository follows a **Simplified Git Flow** strategy to keep `main` always stable and deployable while enabling parallel teamwork with peer review.

---

## 1. Branching Strategy

| Branch | Purpose | Protected | Merges from |
| :--- | :--- | :---: | :--- |
| `main` | Stable, deployable releases (final submission lives here) | Yes | `develop`, `hotfix/*` |
| `develop` | Main integration branch for ongoing team work | Yes | `feat/*`, `fix/*`, `infra/*`, `ci/*`, `monitoring/*`, `docs/*`, `hotfix/*` |
| `feat/<name>` | New application or platform features | No | Branched from `develop` |
| `fix/<name>` | Non-urgent bug fixes | No | Branched from `develop` |
| `infra/<name>` | Terraform & Kubernetes manifests/Helm changes | No | Branched from `develop` |
| `ci/<name>` | CI/CD pipeline workflows | No | Branched from `develop` |
| `monitoring/<name>` | Prometheus, Grafana, Loki, alerts, SLOs | No | Branched from `develop` |
| `docs/<name>` | README, architecture diagram, runbook, postmortem | No | Branched from `develop` |
| `hotfix/<name>` | Urgent production/incident fixes | No | Branched from `main` (merged back into both `main` and `develop`) |

> **Important:** Direct pushes to `main` and `develop` are prohibited. All changes go through a **Pull Request** reviewed by at least **one teammate**.

---

## 2. Day-to-Day Workflow

```bash
# 1. Start from an up-to-date develop branch
git checkout develop
git pull origin develop

# 2. Create a topic branch
git checkout -b feat/health-endpoint

# 3. Make small, focused commits
git add <files>
git commit -m "feat(app): add /health and /metrics endpoints"

# 4. Push your branch and open a Pull Request into develop
git push -u origin feat/health-endpoint
```

### Releasing `develop` to `main`
When a milestone is tested and green on `develop`:
1. Open a Pull Request from `develop` → `main`.
2. Verify all CI status checks pass and obtain at least 1 review approval.
3. Merge using a **Merge Commit** (avoid squash-merging `develop` into `main` so branch histories stay aligned).

---

## 3. Commit Message Convention

We use **Conventional Commits**:

```text
<type>(<optional-scope>): <short imperative summary>
```

Common types:
- `feat`: new feature (`feat(app): add task creation endpoint`)
- `fix`: bug fix (`fix(k8s): adjust readiness probe initialDelaySeconds`)
- `infra`: IaC / Terraform / Kubernetes (`infra(tf): provision kind cluster and namespaces`)
- `ci`: CI/CD workflows (`ci: add Trivy container vulnerability scan`)
- `monitoring`: metrics, dashboards, alerts, logs (`monitoring: add high error rate alert rule`)
- `docs`: documentation (`docs(postmortem): document database outage incident`)
- `test`: unit or integration tests (`test(app): add health endpoint unit tests`)
- `chore`: tooling, config, maintenance (`chore(git): configure repo hygiene and templates`)

---

## 4. Security & Zero-Secrets Policy

- **Never commit** `.env` files, passwords, API tokens, kubeconfigs, private keys, or Terraform state files (`.tfstate`).
- Provide sanitized examples instead (e.g., `.env.example`, `terraform.tfvars.example`).
- Store CI/CD credentials exclusively in **GitHub Actions Secrets**.
- Before pushing, run `git status` and `git diff --staged` to verify no sensitive data is staged.

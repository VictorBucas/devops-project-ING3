# Incident Timeline

## Exercise record

| Field | Value |
|---|---|
| Incident | Redis dependency outage |
| Status | Executed and resolved |
| Severity | SEV-2 |
| Services | `data-processing-api`, `data-processing-worker` |
| Dependency | Redis |
| Environment | Approved non-production Kubernetes namespace |
| Incident commander | @B-Gaspard |

Recorded UTC timestamps and evidence from the executed exercise:

| Evidence field | Recorded value |
|---|---|
| Fault injected (UTC) | 2026-12-15T18:05:06Z |
| Detection (UTC) | 2026-12-15T18:05:22Z |
| Mitigation started (UTC) | 2026-12-15T18:05:29Z |
| Mitigation completed (UTC) | 2026-12-15T18:05:29Z |
| Verification completed (UTC) | 2026-12-15T18:05:57Z |
| All-clear (UTC) | 2026-12-15T18:06:27Z |
| Kubectl context | kind-devops-lab |
| Namespace | r7-test |
| Commit SHA | e401e0a3d252 |
| Image tag | data-processing:r7-test |
| Dashboard/alert evidence | `dependency_up=0` during the outage; `dependency_up=1` after recovery |
| Log evidence | API logs showed `ECONNREFUSED` and `ETIMEDOUT` while Redis had zero replicas |

## Detect

Establish the baseline and keep it visible during the exercise:

```bash
kubectl config current-context
kubectl get deployments,pods,services -n <namespace>
kubectl port-forward -n <namespace> service/data-processing-api 3000:80
curl -f http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/metrics
```

Inject the controlled fault by scaling Redis to zero replicas:

```bash
kubectl scale deployment data-processing-redis -n <namespace> --replicas=0
```

Capture state and logs:

```bash
kubectl get pods -n <namespace> -w
kubectl get events -n <namespace> --sort-by=.lastTimestamp
kubectl logs -n <namespace> deployment/data-processing-api --since=10m
kubectl logs -n <namespace> deployment/data-processing-worker --since=10m
```

Record the detection time and the first observable symptom: alert, dashboard deterioration, pod state, health failure, queue delay, or structured log error.

## Mitigate

Restore Redis capacity first:

```bash
kubectl scale deployment data-processing-redis -n <namespace> --replicas=1
kubectl rollout status deployment/data-processing-redis -n <namespace> --timeout=180s
```

If API or worker pods remain unhealthy, restart only after confirming that Redis is ready:

```bash
kubectl rollout restart deployment/data-processing-api -n <namespace>
kubectl rollout restart deployment/data-processing-worker -n <namespace>
kubectl rollout status deployment/data-processing-api -n <namespace> --timeout=180s
kubectl rollout status deployment/data-processing-worker -n <namespace> --timeout=180s
```

Record the mitigation timestamp and the first indication of recovery.

## Fix

Redis restoration is the immediate fix for this exercise. Lasting fixes are reviewed changes delivered through source control and CI/CD, not undocumented live-cluster edits. Add actions to the postmortem for bounded Redis retries/timeouts, resilience or high availability, scheduling safeguards, earlier symptom alerts, and accurate readiness behavior.

## Verify

```bash
kubectl get deployments,pods -n <namespace>
kubectl get endpoints data-processing-redis -n <namespace>
kubectl rollout status deployment/data-processing-redis -n <namespace> --timeout=180s
kubectl rollout status deployment/data-processing-api -n <namespace> --timeout=180s
kubectl rollout status deployment/data-processing-worker -n <namespace> --timeout=180s
curl -f http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/metrics
```

Observe for at least one monitoring interval. Confirm no pod is unavailable or restarting, Redis connection errors stop, queue processing resumes, and error/latency metrics return to baseline.

## All-clear

Declare all-clear only when health succeeds, all desired replicas are ready, queue processing succeeds, metrics and dashboards return to baseline, and Redis errors stop in structured logs. Record the UTC time in this document.

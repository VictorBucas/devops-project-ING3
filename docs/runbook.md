# Incident Runbook

## Safety

- Use only an approved non-production namespace.
- Confirm the current cluster and namespace before every action.
- Never inject faults in a production context.
- Do not print Secret values.

```bash
kubectl config current-context
kubectl get namespaces
kubectl get deployments,pods -n <namespace>
```

## Scenario 1: Redis unavailable

### Symptoms

- Redis pod is missing, `Pending`, or `CrashLoopBackOff`.
- API or worker logs contain Redis connection or timeout errors.
- Queue processing stops or queue depth rises.
- Error rate or latency alert fires.

### Checks

```bash
kubectl get deployment redis -n <namespace>
kubectl get pods -n <namespace> -l app=redis
kubectl describe pod -n <namespace> -l app=redis
kubectl logs -n <namespace> deployment/redis --since=15m
kubectl logs -n <namespace> deployment/data-processing-api --since=15m
kubectl logs -n <namespace> deployment/data-processing-worker --since=15m
kubectl get events -n <namespace> --sort-by=.lastTimestamp
```

### Mitigation

```bash
kubectl scale deployment redis -n <namespace> --replicas=1
kubectl rollout status deployment/redis -n <namespace> --timeout=180s
kubectl rollout status deployment/data-processing-api -n <namespace> --timeout=180s
kubectl rollout status deployment/data-processing-worker -n <namespace> --timeout=180s
```

### Verification

```bash
kubectl get deployments,pods -n <namespace>
kubectl get endpoints redis -n <namespace>
kubectl port-forward -n <namespace> service/data-processing-api 3000:3000
curl -f http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/metrics
```

Example Loki query:

```text
{namespace="<namespace>"} |= "redis" |= "error"
```

Declare all-clear only after Redis and application pods are ready, health and metrics succeed, queue processing resumes, and Redis errors stop.

## Scenario 2: API crash loop or failed rollout

### Symptoms

- API pod enters `CrashLoopBackOff`, `Pending`, or `ImagePullBackOff`.
- Readiness never succeeds.
- Availability or error-rate alert fires.
- Rollout status times out.

### Checks

```bash
kubectl get deployments,pods -n <namespace>
kubectl rollout status deployment/data-processing-api -n <namespace> --timeout=180s
kubectl get events -n <namespace> --sort-by=.lastTimestamp
kubectl describe deployment data-processing-api -n <namespace>
kubectl logs -n <namespace> deployment/data-processing-api --previous --since=15m
kubectl logs -n <namespace> deployment/data-processing-api --since=15m
```

Inspect deployed image and configuration without exposing Secret data:

```bash
kubectl get deployment data-processing-api -n <namespace> -o jsonpath='{range .spec.template.spec.containers[*]}{.name}{" image="}{.image}{" imagePullPolicy="}{.imagePullPolicy}{"\n"}{end}'
kubectl get configmap -n <namespace>
kubectl get secret -n <namespace>
```

### Mitigation

```bash
kubectl rollout history deployment/data-processing-api -n <namespace>
kubectl rollout pause deployment/data-processing-api -n <namespace>
kubectl rollout undo deployment/data-processing-api -n <namespace>
kubectl rollout status deployment/data-processing-api -n <namespace> --timeout=180s
```

Repair configuration or resource failures through source-controlled CI/CD rather than undocumented live-cluster changes.

### Verification

```bash
kubectl get deployments,pods -n <namespace>
kubectl rollout status deployment/data-processing-api -n <namespace> --timeout=180s
kubectl port-forward -n <namespace> service/data-processing-api 3000:3000
curl -f http://127.0.0.1:3000/health
curl -fsS http://127.0.0.1:3000/metrics
```

Example Loki queries:

```text
{namespace="<namespace>"} |= "error"
{namespace="<namespace>"} | json | level="error"
```

Declare all-clear only after the API deployment is fully rolled out, readiness succeeds, health and metrics are stable, and error logs stop.

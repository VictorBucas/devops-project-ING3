# Postmortem: Redis Dependency Outage Exercise

## Summary

A controlled outage removed all Redis replicas in a non-production Kubernetes namespace to validate incident detection and recovery. The exercise tests whether the team can detect degradation, restore the dependency, verify recovery, and document the incident without blaming individuals.

## Impact

- Redis-backed queue operations become unavailable.
- The worker cannot process queued jobs while Redis is unavailable.
- API behavior degrades for operations that require Redis.
- Record the actual user impact from the executed exercise rather than estimating it.

## Detection

Detection may come from an API availability, error-rate, or latency alert; Kubernetes pod state; Redis or worker metric degradation; structured application logs; or a Grafana dashboard.

## Timeline

Complete this table with UTC timestamps captured during execution.

| Time (UTC) | Phase | Event | Evidence |
|---|---|---|---|
| 2026-12-15T18:05:06Z | Fault | Redis scaled to zero replicas | `kubectl scale deployment r7-test-data-processing-redis --replicas=0` |
| 2026-12-15T18:05:22Z | Detection | `/health` returned 503 and Redis dependency was down | HTTP 503 plus `dependency_up=0` |
| 2026-12-15T18:05:29Z | Mitigation | Redis scaled back to one replica | Redis rollout completed |
| 2026-12-15T18:05:57Z | Verification | Health, metrics, pods, and logs checked | `dependency_up=1`; Redis/API/worker all ready |
| 2026-12-15T18:06:27Z | All-clear | Service stable and job processing verified | Text job completed with `status=completed` |

## Root Cause: 5 Whys

1. **Why was queue processing unavailable?** Redis had no available replicas.
2. **Why was Redis unavailable?** Redis was intentionally scaled to zero for the fault-injection exercise.
3. **Why did the outage affect the service?** Queue operations and worker processing depend on Redis.
4. **Why did recovery require manual operator action?** The exercise did not include an automated restart or other automated self-healing for the forced replica change.
5. **Why could an operator be slow to recover?** The team had not demonstrated the complete detection-to-all-clear procedure with timestamped evidence.

The systemic cause is an insufficiently exercised Redis dependency recovery process. This is a process and resilience gap, not evidence of individual blame.

## Contributing Factors

- Redis is a shared dependency for API and worker processing.
- Recovery depends on following the runbook.
- The deployed Redis configuration may use a single replica.
- Alerts, dashboards, and logs must be validated with a real injection.

## What Went Well

The failure was visible quickly: `/health` changed from 200 to 503 and metrics changed `dependency_up` from 1 to 0. The API emitted structured JSON logs naming Redis connection failures. Restoration took less than one minute and did not require application redeployment.

## What Went Poorly

The exercise relied on manual `kubectl scale` commands. It did not test an automated alert or a production alerting backend because no Prometheus/Grafana/Loki stack was connected to this kind deployment.

## Where We Got Lucky

The dedicated `r7-test` namespace isolated the exercise from existing `dev`, `staging`, and `prod` workloads. Redis had no important data in the exercise environment, and the application state was disposable.

## Corrective Actions

| Action | Owner | Deadline | Priority | Verification |
|---|---|---|---|---|
| Execute the Redis outage and attach timestamped evidence | Incident commander | 2026-12-31 | P1 | Timeline and captured evidence |
| Add or tune Redis/API availability alert | Observability owner | 2027-01-15 | P1 | Alert fires and resolves during exercise |
| Document dashboard and Loki log queries | Observability owner | 2027-01-15 | P2 | Queries reproduce from README/runbook |
| Add bounded Redis retry and timeout behavior, if absent | Application owner | 2027-01-31 | P1 | Unit tests and fault injection pass |
| Improve Redis resilience where appropriate | Platform owner | 2027-02-15 | P2 | Deployment review and recovery test |
| Schedule a recurring game day | Team lead | 2027-03-01 | P2 | Calendar entry and exercise record |

Before submission, replace role descriptions with named team members and agree on deadlines.

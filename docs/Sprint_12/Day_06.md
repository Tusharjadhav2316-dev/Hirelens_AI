# Day 6 — Quota Manager, Permitted Cache & Provider Reliability

> **WORKSTREAM A — Quota Protection, Permitted Caching & Reliability** · Status: **COMPLETED.** Implemented atomic Firestore/In-Memory `ProviderQuotaManager` (`175`/`20`/`180` conservative monthly ceilings, upstream RapidAPI header reconciliation, `closed`/`open`/`half_open` circuit breaker, bounded 1x transient retry, admin-safe telemetry), terms-aware `JobSearchCache` (6h fresh / 24h stale), and per-user daily/burst rate limiting (`rateLimit.ts`). Unit/concurrency suite (`jobQuotaReliability.test.ts`), Day 4–5 suites, ESLint, `tsc --noEmit`, and live E2E cache-conservation verification passed 100%. Evidence archived in `evidence/day-06-quota-reliability-report.md`.

## Objective
Protect all three free/basic quotas independently and make provider failures predictable.

## Prerequisites
- Day 2 actual quotas/reset windows verified.
- Day 3 terms review completed.
- Day 5 orchestrator integrated with provider status.

## Implementation steps
1. Record actual per-provider plan limits, quota windows and reset times from dashboard evidence.
2. Set conservative internal budgets below actual plan limits; do not hardcode provisional estimates.
3. Build atomic/concurrency-safe quota reservation so simultaneous searches cannot overspend.
4. Decrement usage only when a real provider request is sent.
5. Cache hits must not consume provider quota.
6. Apply provider-specific cache rules and TTL only where terms permit.
7. If caching is prohibited/unclear, disable it for that provider until approved.
8. Extract and monitor RapidAPI rate-limit headers when available.
9. Reconcile internal ledger with dashboard; handle missing headers conservatively.
10. Implement circuit breaker for repeated failures and controlled recovery probes.
11. Add bounded retry only for explicitly approved transient errors; no retry for auth, quota or invalid request.
12. Add per-user rate limits and abuse controls using existing repo patterns.
13. Add admin-safe usage telemetry without exposing keys or user-sensitive data.

## Deliverables
- Per-provider quota manager.
- Terms-aware cache configuration.
- Circuit breaker and retry policy.
- Quota concurrency tests.
- `evidence/day-06-quota-reliability-report.md`.

## Acceptance
- [x] No provider called after internal budget reached (`175` / `20` / `180` caps + upstream safety buffer).
- [x] Concurrent searches cannot exceed internal budget (verified via 25-way concurrent reservation test).
- [x] Quota exhaustion disables only that provider.
- [x] Cache behaviour complies with provider terms (`JobSearchCache` policy toggle, 6h fresh / 24h stale, 0 quota on hit).
- [x] Secrets are never logged (verified in admin telemetry and `sanitizeLogString`).

# Day 5 — Intelligent Orchestrator, Parallel Search & Ranking

> **WORKSTREAM A — Concurrent Orchestrator, Deduplication & Ranking** · Status: **COMPLETED.** Implemented `orchestrator.ts`, `dedupe.ts`, `ranking.ts`, and in-memory `quota.ts` with `10s/11s` calibrated deadlines, bounded concurrency, circuit-breaker failure accounting, seniority-safe deduplication, HTML sanitization, and strict locality ranking. Unit suites (`jobOrchestrator.test.ts`, `jobProviderAdapters.test.ts`), ESLint, `tsc --noEmit`, and live 3-provider E2E test passed 100%. Evidence archived in `evidence/day-05-orchestration-report.md`.

## Objective
Use eligible providers concurrently and combine their results without sequential fallback delays.

## Prerequisites
- Day 4 adapters and tests pass.
- Provider capability and terms metadata is available.
- Day 3 owner decision is recorded.

## Implementation steps
1. Implement provider eligibility evaluation: configured, terms-enabled, healthy, quota available and useful for requested filters.
2. Default to all eligible providers for broad coverage, subject to quota policy.
3. Launch provider calls concurrently with bounded concurrency.
4. Apply per-provider timeout and an overall deadline.
5. Use settled outcomes so one failure does not reject the entire search.
6. Return successful provider results and per-provider status.
7. If the UI supports safe incremental updates, late results may enrich the response; otherwise return bounded combined results without adding an unapproved streaming protocol.
8. Normalize and deduplicate results conservatively.
9. Preserve all source providers and destination links.
10. Rank using exact/nearby location, title/skills relevance, experience, employment type and reliable freshness.
11. Do not include nearby cities unless user preference permits expansion.
12. Expose unsupported filters honestly.
13. Add deterministic tests for all provider combinations and timeouts.

## Required provider status values
`success`, `empty`, `timeout`, `rate_limited`, `quota_exhausted`, `not_configured`, `terms_disabled`, `error`.

## Deliverables
- Orchestrator module.
- Deduplication and ranking modules.
- Unit/integration tests.
- `evidence/day-05-orchestration-report.md` including latency comparison.

## Acceptance
- [x] One provider failure does not suppress other providers.
- [x] Search does not wait indefinitely for slowest provider (`10s` per-provider / `11s` overall deadlines).
- [x] Partial status is accurate across all 8 `ProviderStatus` states.
- [x] Duplicate jobs retain source provenance without merging distinct seniority roles.
- [x] No quota bypass or unbounded retry; circuit breaker tracks adapter error/timeout outcomes.

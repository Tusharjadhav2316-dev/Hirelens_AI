# Day 05 — Intelligent Orchestrator, Parallel Search & Ranking Report

**Date:** 2026-12-14  
**Status:** IMPLEMENTATION COMPLETE & VERIFIED  
**Test Suites:**  
- `frontend/tests/jobOrchestrator.test.ts` — **PASS (9/9 sections)**  
- `frontend/tests/jobProviderAdapters.test.ts` — **PASS (7/7 sections)**  
- `eslint lib/jobs tests/jobProviderAdapters.test.ts tests/jobOrchestrator.test.ts` — **PASS (0 errors, 0 warnings)**  
- `tsc --noEmit` — **PASS (0 errors)**  
- Live Real-Time E2E Multi-Provider Verification — **PASS (`overallStatus: success`, 60 raw → 35 Pune-filtered jobs)**

---

## 1. Implementation Boundary

All Day 5 orchestration, conservative deduplication, deterministic multi-factor ranking, and in-memory quota/circuit-breaker modules reside in `frontend/lib/jobs/`:

```text
frontend/lib/jobs/
├── index.ts              # Barrel exports
├── types.ts              # CanonicalJob (with optional publisher attribution), OrchestratorOptions
├── config.ts             # RapidAPI config & sanitizeLogString()
├── quota.ts              # ProviderQuotaManager (in-memory pre-Day-6 quota & failure tracker)
├── dedupe.ts             # Conservative deduplication, seniority guard, URL validation, HTML sanitization
├── ranking.ts            # Deterministic multi-factor ranking & strict locality policy
├── orchestrator.ts       # JobOrchestrator: eligibility, bounded concurrency, deadlines, fault isolation
└── providers/
    ├── jsearch.ts        # JSearchAdapter (/search-v2)
    ├── indeed.ts         # IndeedAdapter (/jobs/search)
    ├── glassdoor.ts      # GlassdoorAdapter (/jobs/search)
    └── index.ts          # Adapter registry & factory
```

---

## 2. Hardening & Defect Fixes Applied in Day 5 Closeout

1. **Calibrated Deadlines & Enforced `concurrencyLimit` (`orchestrator.ts`):**
   - Raised `DEFAULT_PER_PROVIDER_TIMEOUT_MS` from `5000 ms` to `10000 ms` and `DEFAULT_OVERALL_TIMEOUT_MS` from `6000 ms` to `11000 ms` after live E2E testing showed Indeed (`8462 ms`) and Glassdoor (`5012–5169 ms`) frequently timed out at 5s.
   - Implemented `mapWithConcurrency` so `options.concurrencyLimit` (default `3`) is strictly enforced.
2. **Fixed Circuit-Breaker Failure Accounting (`orchestrator.ts`):**
   - Adapters handle HTTP 5xx and fetch exceptions internally by returning `{ status: "error" }` instead of throwing. Previously, `ProviderQuotaManager.recordFailure()` in the `catch` block was unreachable.
   - Now `recordFailure()` is called on returned `"error"`, `"timeout"`, and `"rate_limited"` outcomes, and `"rate_limited"` only marks quota exhausted when `quotaRemaining <= 0` is explicitly reported.
3. **Seniority Guard, HTML Sanitization & Location Compatibility (`dedupe.ts`):**
   - Added `haveCompatibleSeniority()` so distinct roles at the same company/city (e.g., `"React Developer"`, `"Senior React Developer"`, `"React Developer Intern"`) are never merged.
   - Added `sanitizeJobDescription()` (strips `<script>`, `<style>`, HTML tags, decodes entities) and `isValidHttpUrl()`.
   - Fixed `areLocationsCompatible()` when a location is missing so it only matches if both listings are explicitly remote.
4. **Honest Capabilities & Non-Fabricated `remote` Field (`providers/*.ts`):**
   - Set `salaryFilter: false` on all three adapters and disclosed `"salaryFilter"` in `unsupportedFilters` when `salaryMin`/`salaryMax` is provided.
   - Removed `Boolean(request.remote)` fallback in `IndeedAdapter` and `GlassdoorAdapter` so `remote` is `"unknown"` unless the job title or location explicitly states `"remote"`, while forwarding `"remote"` in the upstream search query when `request.remote` is true.
   - Preserved JSearch `job_publisher` in `CanonicalJob.publisher`.
5. **Type Safety & Lint Hygiene:**
   - Removed all `@typescript-eslint/no-explicit-any` usages and unused imports across `frontend/lib/jobs/**` and Sprint 12 test suites (`eslint` exits 0).

---

## 3. Concurrency Latency Comparison (Live RapidAPI Measurement)

Query: `"React Developer"` in `"Pune"` (`countryCode: "in"`, `employmentType: "full_time"`, `allowNearbyCities: false`, with sample React/TypeScript resume).

| Execution Mode | JSearch | Indeed12 | Glassdoor | Sequential Sum | Actual Wall Time | Speedup |
|---|---|---|---|---|---|---|
| **Old Default (5s/6s)** | `4350 ms` (10 jobs) | `5010 ms` (**timeout**) | `5012 ms` (**timeout**) | — | `5272 ms` (`partial`) | 2/3 timed out |
| **Updated Default (10s/11s)** | `4353 ms` (10 jobs) | `4630 ms` (20 jobs) | `5169 ms` (30 jobs) | `14152 ms` | **`6038 ms`** (`success`) | **2.34x faster** |

- **Raw → Filtered Results:** `60` raw jobs harvested across 3 providers → `0` cross-provider duplicates merged → `35` Pune-compatible jobs returned after strict locality enforcement (`25` non-Pune/unrelated listings excluded).
- **Live RapidAPI Quota Headers Captured:** Indeed12 remaining `22`, Glassdoor remaining `197` (JSearch omits rate-limit headers).
- **Security Check:** Zero API key occurrences in serialized responses; `sanitizeLogString()` verified against live key.

---

## 4. Test Verification Summary

| Command | Scope | Result |
|---|---|---|
| `tsx tests/jobProviderAdapters.test.ts` | Registry, redaction, missing key, normalization, HTML sanitization, URL validation, remote honesty, 429/malformed JSON | **PASS** |
| `tsx tests/jobOrchestrator.test.ts` | Normalization, dedupe, seniority guard, strict locality ranking, ATS resume match, eligibility, `Promise.allSettled`, timeouts, circuit breaker, bounded concurrency | **PASS** |
| `eslint lib/jobs tests/jobProviderAdapters.test.ts tests/jobOrchestrator.test.ts` | Static lint & type rules | **PASS (0 errors, 0 warnings)** |
| `tsc --noEmit` | Full frontend TypeScript check | **PASS (exit 0)** |

# Day 06 — Quota Manager, Terms-Aware Cache & Provider Reliability Report

**Date:** 2026-12-14  
**Status:** IMPLEMENTATION COMPLETE & VERIFIED  
**Test Suites:**  
- `frontend/tests/jobQuotaReliability.test.ts` — **PASS (9/9 sections)**  
- `frontend/tests/jobOrchestrator.test.ts` — **PASS (9/9 sections)**  
- `frontend/tests/jobProviderAdapters.test.ts` — **PASS (7/7 sections)**  
- `eslint lib/jobs tests/jobProviderAdapters.test.ts tests/jobOrchestrator.test.ts tests/jobQuotaReliability.test.ts` — **PASS (0 errors, 0 warnings)**  
- `tsc --noEmit` — **PASS (0 errors)**  
- Live Day 6 Cache & Quota E2E Verification — **PASS (`3474 ms` live → `4 ms` fresh cache hit, `0` extra quota spent)**

---

## 1. Architecture & Modules Delivered

```text
frontend/lib/jobs/
├── quota.ts          # VERIFIED_PROVIDER_BUDGETS, atomic QuotaLedgerStore (Firestore + InMemory),
│                     # header reconciliation, circuit breaker (closed/open/half_open), admin telemetry
├── cache.ts          # JobSearchCache, terms-aware DEFAULT_CACHE_POLICIES (6h fresh / 24h stale),
│                     # deterministic SHA-256 request key, Firestore + InMemory cache stores
├── rateLimit.ts      # Per-user daily (30/day) & burst (6/min) atomic rate limiter
├── orchestrator.ts   # Cache-first dispatch, pre-flight atomic quota reservation & release,
│                     # bounded 1x transient retry, emergency stale fallback
├── providers/
│   ├── indeed.ts     # Extracts x-ratelimit-requests-remaining, limit, reset headers
│   └── glassdoor.ts  # Extracts x-ratelimit-requests-remaining, limit, reset headers
└── index.ts          # Unified exports
```

---

## 2. Verified Budgets, Ceilings & Reconciliation Rules

| Provider | Verified Plan Limit | Internal Monthly Budget | Safety Buffer | Header Authority | Low-Quota Retry Stop |
|---|---|---|---|---|---|
| **JSearch** (`jsearch`) | 200 / month | **175 / month** | 25 | Omitted by upstream (`internal` ledger authoritative) | `<= 15` remaining |
| **Indeed12** (`indeed`) | 25 / month | **20 / month** | 5 | `x-ratelimit-requests-*` headers reconciled | `<= 5` remaining |
| **Glassdoor** (`glassdoor`) | 200 / month | **180 / month** | 20 | `x-ratelimit-requests-*` headers reconciled | `<= 15` remaining |

- **Atomic Concurrency Guard:** `reserveQuota()` atomically checks `Math.min(budget - used, upstreamRemaining - safetyBuffer) > 0` before dispatching any outbound `fetch()`.
- **Firestore Persistence:** `FirestoreQuotaLedgerStore` stores monthly counters atomically via `db.runTransaction` at `jobSearchQuota/{provider}_{yyyy_mm}`, failing closed on transaction errors to protect against RapidAPI overages.
- **Unused Reservation Release:** If `globalAbort` trips while queued behind `concurrencyLimit` before `fetch()` starts, `releaseReservation()` refunds the unit.

---

## 3. Terms-Aware Cache Policy

| Provider | Caching Enabled | Fresh TTL | Stale Fallback TTL | Basis |
|---|---|---|---|---|
| **JSearch** | `true` | 6 hours (`21,600,000 ms`) | 24 hours (`86,400,000 ms`) | Day 2 terms review permits short-lived 6h quota-conservation cache |
| **Indeed12** | `true` | 6 hours (`21,600,000 ms`) | 24 hours (`86,400,000 ms`) | Day 2 compliance rule (no permanent harvesting; user-scoped/short-lived TTL) |
| **Glassdoor** | `true` | 6 hours (`21,600,000 ms`) | 24 hours (`86,400,000 ms`) | Day 2 compliance rule with explicit attribution preserved |

- Fresh cache hits return `fromCache: true, cacheStatus: "fresh"` before quota reservation (**0 quota consumed**).
- Emergency stale fallback only triggers when `staleEntry.jobs.length > 0` and upstream fails (`error`, `timeout`, `rate_limited`, `quota_exhausted`, `circuit_open`), returning a warning and `cacheStatus: "stale"`.
- Toggling `JobSearchCache.setPolicy(provider, { enabled: false })` immediately disables both cache reads and writes for that provider.

---

## 4. Circuit Breaker, Bounded Retry & User Abuse Controls

- **Circuit Breaker (`closed` → `open` → `half_open`):**
  - Opens after `5` consecutive failures (`error`, `timeout`, `rate_limited`) for a `60,000 ms` cooldown.
  - After cooldown, allows **1 single recovery probe** (`half_open`, `probeInFlight = true`) while blocking concurrent callers (`PROBE_IN_FLIGHT`). Probe success closes the circuit; probe failure immediately re-opens it.
- **Bounded Transient Retry:**
  - Maximum `1` retry (`250 ms` backoff) **only** for `FETCH_EXCEPTION` and `UPSTREAM_HTTP_500/502/503/504`, gated by deadline headroom (`< 60%` elapsed), a second atomic quota reservation, and remaining quota above `lowQuotaRetryThreshold`.
  - **Never retries** `401`/`403` auth errors, `429` rate limits, `INVALID_PARAMETERS`, or `TIMEOUT`.
- **Per-User Rate Limit (`rateLimit.ts`):**
  - Atomic Firestore transaction on `users/{uid}/jobSearchUsage/{YYYY-MM-DD}` enforcing `30` searches/day and `6` searches/minute burst ceiling per user.
- **Admin-Safe Telemetry (`ProviderQuotaManager.getAdminTelemetry()`):**
  - Returns per-provider monthly budget, used, remaining, upstream headers, circuit state, failure code (sanitized), and cache hit/miss/stale counts with **zero secrets or user PII**.

---

## 5. Verification Evidence

### Automated Unit & Concurrency Tests (`tsx tests/jobQuotaReliability.test.ts`)
1. Conservative budgets (`175 / 20 / 180` below `200 / 25 / 200`) — **PASS**
2. 25 concurrent searches with 3 Indeed units remaining: exactly `3` outbound Indeed calls, `22` `quota_exhausted`, JSearch served all `25` — **PASS**
3. Upstream header reconciliation (`upstreamRemaining=6` with buffer `5` → `1` call allowed, next blocked) & missing-header handling — **PASS**
4. Fresh cache hit (`0` adapter calls, `0` quota spent) & policy-disable toggle — **PASS**
5. 24h emergency stale cache fallback on `UPSTREAM_HTTP_503` — **PASS**
6. Circuit breaker `open` → cooldown → single `half_open` recovery probe → `closed` — **PASS**
7. Bounded 1x retry on `503`, zero retry on `401` and low-quota Indeed (`<= 5` remaining) — **PASS**
8. Per-user concurrent burst (`4/8` allowed) & daily ceiling enforcement — **PASS**
9. Admin telemetry structure & zero secret leakage — **PASS**

### Live Real-Time E2E Cache & Quota Verification
- **Search 1 (Live JSearch):** `status=success`, `fromCache=false`, `elapsed=3474ms`, `jobs=10` → Telemetry: `used=1`, `remaining=174`, `cacheMisses=1`, `cacheHits=0`.
- **Search 2 (Identical Query):** `status=success`, `fromCache=true`, `cacheStatus=fresh`, `elapsed=4ms`, `jobs=10` → Telemetry: `used=1`, `remaining=174`, `cacheMisses=1`, `cacheHits=1`.

# Multi-Provider Job Search Architecture

## 1. High-level flow

User preferences → authenticated Next.js search route → provider orchestrator → eligible provider adapters run concurrently → provider-specific response validation → canonical normalization → deduplication → ranking → partial/complete result response → existing Job Search UI.

## 2. Suggested code boundaries

Adapt paths to the actual repository audit; do not create duplicate structures if equivalent modules already exist.

- `lib/jobs/providers/types.ts` — provider interfaces and capability declarations.
- `lib/jobs/providers/jsearch.ts` — JSearch adapter.
- `lib/jobs/providers/indeed.ts` — Indeed adapter.
- `lib/jobs/providers/glassdoor.ts` — Glassdoor adapter.
- `lib/jobs/orchestrator.ts` — provider selection, parallel execution, deadline and partial failures.
- `lib/jobs/normalize.ts` — canonical job transformation and validation.
- `lib/jobs/dedupe.ts` — canonical URL and conservative duplicate grouping.
- `lib/jobs/ranking.ts` — transparent preference-based ranking.
- `lib/jobs/quota.ts` — provider quota ledger and budget policy.
- `lib/jobs/cache.ts` — cache only when each provider's terms permit.
- `app/api/jobs/search/route.ts` — authenticated entry point.

These are proposed names, not mandates. Follow the actual repository structure and Day 1 findings.

## 3. Provider interface

Each adapter should expose:
- `providerId`
- `capabilities`
- `healthCheck` or a safe health state derived from actual requests
- `search(normalizedRequest, timeoutSignal)`
- response normalization
- error classification
- rate-limit metadata extraction

A provider adapter must not make hidden retries or spend quota unexpectedly. Retry only explicitly approved transient cases, with a strict retry count and quota accounting.

## 4. Canonical request

Fields should include only what the UI currently supports and the provider can map:
- keywords/job title
- location text
- country code where supported
- remote preference
- employment type
- experience level
- salary bounds
- posted-date range
- page/page size
- sort preference

Return a capability map per provider. Unsupported filters must be disclosed or disabled; never pretend all providers applied all filters.

## 5. Canonical job result

Required fields:
- stable internal result id
- title
- employer/company (nullable if absent)
- location (nullable if absent)
- description/snippet (nullable)
- destination URL (required to show an actionable listing)
- source provider
- source provider job id (if supplied)
- fetched timestamp
- posted timestamp (nullable)
- salary and currency (nullable)
- employment type (nullable)
- remote status (`true | false | unknown`)
- source provenance
- verification state (`unverified | sampled | confirmed_active | uncertain | stale`)

Preserve provider raw payload only if terms and data minimization permit it. Avoid storing full descriptions by default.

## 6. Concurrency and latency

- Launch eligible providers concurrently with `Promise.allSettled` or equivalent bounded concurrency.
- Apply a per-provider timeout and an overall response deadline.
- Return successful providers' results even when another provider fails.
- If streaming/incremental UI is not already supported, do not introduce a fragile new streaming protocol during this sprint. Return a bounded response and include provider status metadata.
- A later response may enrich results only if a safe request/session correlation mechanism exists and duplicate handling is deterministic.
- Cancel outstanding requests when the user changes search, where supported.
- Never make the UI wait indefinitely for the slowest provider.

## 7. Provider eligibility policy

A provider is eligible only if:
- configured and subscription is usable;
- not disabled by circuit breaker;
- quota budget remains;
- the provider can express enough of the user's search to be useful;
- terms permit the intended use.

The orchestrator should select all eligible providers by default for broad coverage, but may prioritize a subset if quota protection requires it. The decision must be logged with reason codes.

## 8. Deduplication

Use a layered strategy:
1. Exact canonical destination URL.
2. Exact provider job ID within the same provider.
3. Normalized title + employer + location with conservative similarity thresholds.

Do not merge jobs solely because titles match. Keep all contributing providers in `sourceProviders[]`; retain a preferred canonical outbound URL and alternative source URLs where permitted.

## 9. Ranking

Ranking must be explainable and deterministic. Recommended dimensions:
- exact location match
- nearby location match (only when user enabled nearby search)
- title/keyword relevance
- skills relevance from existing resume matcher where available
- experience level
- employment type/remote preference
- freshness when reliable posting dates exist
- source quality measured from benchmark evidence

Do not show fabricated match percentages. If the existing `analyzeJobMatch()` is reused, expose confidence and evidence basis and allow an unavailable score.

## 10. Quotas, cache and reliability

- Maintain a separate quota ledger for each provider.
- Use conservative internal caps below verified plan limits.
- Record request count, reset window, remaining headers, error rate and last successful request.
- Cache only after terms review. Provider-specific cache TTL may differ.
- If caching is prohibited or restricted, do not cache restricted fields; ask owner/legal review if unclear.
- Circuit breaker: temporarily stop a provider after configurable consecutive failures; recover with a controlled probe.
- No infinite retries; no retry storms.
- Return provider statuses: `success`, `empty`, `timeout`, `rate_limited`, `quota_exhausted`, `not_configured`, `terms_disabled`, `error`.

## 11. Security

- API keys remain server-side environment secrets.
- Never prefix secrets with `NEXT_PUBLIC_`.
- Never log secret values, full authorization headers or raw request headers.
- Validate user input and provider response payloads.
- Sanitize HTML descriptions before display.
- Enforce Firebase authentication and per-user rate limits using existing patterns.
- Avoid storing resumes or unnecessary personal information in provider logs.

## 12. API response concept

Return:
- normalized jobs
- `providerStatus[]` with provider, status, elapsedMs, resultCount, quotaRemaining (if available), reason
- `partial` boolean
- `searchedAt`
- capability/unsupported-filter information
- pagination metadata where meaningful

Do not expose private quota/account details to ordinary users; keep detailed telemetry server-side.

## 13. Persistence and tracking

Respect existing Firestore architecture discovered on Day 1. Saved jobs and application tracking remain authenticated and user-scoped. "Applied" requires explicit user confirmation; opening a provider link should be recorded as `Link Opened`, not `Applied`.

## 14. Acceptance conditions

- All three adapters tested independently.
- Parallel execution is bounded and does not wait indefinitely.
- One provider failure does not suppress successful providers.
- Quota exhaustion disables only that provider.
- Results have accurate source attribution.
- Deduplication preserves source provenance.
- No unsupported filter is falsely applied.
- No fabricated job fields or scores.
- Existing Job Search UI and other dashboard features remain functional.

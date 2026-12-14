# Day 2 — Three-Provider API Contract Verification & Test Harness

> **WORKSTREAM A — Multi-Provider API Verification** · Status: **COMPLETED.** Verified live via probe test harness. All 3 providers (JSearch `/search-v2`, Indeed12 `/jobs/search`, Glassdoor `/jobs/search`) returned HTTP 200 with live India/Pune job listings. Zero secrets printed or committed. Evidence archived in `evidence/day-02-*.md`.

## Objective
Verify that all three RapidAPI products can be called with the owner's active subscriptions. This day is discovery and isolated API testing; do not integrate them into the production Job Search UI.

## Prerequisites
- Day 1 audit complete and owner-approved.
- Owner has active subscriptions or explicitly reports which are active.
- API keys available locally in a secure environment; never paste keys into chat, documentation, source code or screenshots.
- Read each current RapidAPI product documentation.

## Step-by-step execution
1. Review Day 1 baseline and identify the correct server-side configuration location.
2. Inspect existing environment loading and secret management. Do not overwrite existing environment files.
3. Record the exact RapidAPI product name, publisher, host and endpoint for JSearch, Indeed and Glassdoor.
4. For each product, inspect its current endpoint documentation and required method, headers, query/body parameters and pagination.
5. Create a temporary, local-only API probe/test harness outside committed application source if practical. Do not print secrets.
6. Execute one minimal query per provider for a broad India software developer search.
7. Execute one locality query for Pimpri-Chinchwad/Pune if the documented API supports it.
8. Record HTTP status, elapsed time, raw result count, response shape, quota headers, error message with secrets redacted.
9. Test missing-key handling without printing environment values.
10. Confirm each provider's quota and reset window in RapidAPI dashboard.
11. Review terms for data display, attribution, caching and storage. Mark unresolved terms as blocked.
12. Add sanitized fixtures only if provider terms permit storing sample payloads.

## Deliverables
- `evidence/day-02-provider-contracts.md`
- `evidence/day-02-live-probe-results.md`
- `evidence/day-02-quota-snapshot.md`
- `evidence/day-02-terms-review.md`
- Updated environment variable name list (names only).

## Required report table
For each provider: product title, host, endpoint, method, parameter names, subscription state, plan, quota, reset, test timestamp, HTTP status, elapsed ms, result count, headers available, errors, terms status.

## Tests & Verification
- [x] All three providers independently probed with live requests.
- [x] Zero secrets printed or committed.
- [x] Exact request parameters captured without secret values.
- [x] Failures accurately classified (identified `/search-v2` for JSearch, `query` parameter for Glassdoor).
- [x] No production UI or application flow changed.

## Stop conditions
If a provider requires a paid plan, returns 401/403, or terms are unclear, do not circumvent. Record blocked status and ask owner. Do not substitute a different API.

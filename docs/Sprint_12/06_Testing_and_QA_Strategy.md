# Testing & QA Strategy — Multi-Provider Job Discovery

## Provider contract tests
For each adapter test:
- required credentials missing;
- correct host and endpoint;
- required parameter mapping;
- valid success payload;
- empty result;
- malformed payload;
- 401/403 authentication error;
- 429 rate limit;
- 5xx provider error;
- timeout;
- quota headers present/absent;
- unexpected response shape;
- secret redaction.

Use sanitized recorded fixtures where terms permit. Do not commit real credentials or sensitive payloads.

## Orchestrator tests
- all providers succeed;
- one succeeds and two fail;
- one returns empty;
- one times out while others succeed;
- quota exhausted for one provider;
- provider disabled by terms;
- cancellation on new user search;
- overall deadline respected;
- deterministic provider selection;
- no unbounded retries;
- partial flag accurate.

## Normalization/deduplication tests
- same URL across providers;
- same job with tracking parameters;
- same title but different employers;
- same employer/title but different locations;
- missing salary/date/company;
- invalid URL;
- HTML description sanitization;
- sourceProviders provenance retained.

## Quota tests
- decrement only when a real provider request is sent;
- no decrement on cache hit;
- no request after internal budget reached;
- reset window handled correctly;
- concurrent requests cannot overspend internal budget;
- missing rate-limit headers handled conservatively;
- dashboard quota reconciled without assuming headers are authoritative.

## Ranking tests
- exact location above nearby location when preference is exact;
- nearby jobs excluded when expansion is disabled;
- fresher reliable listing above older equivalent listing;
- unsupported filter not represented as applied;
- no fabricated match score;
- deterministic tie-breaks.

## UI regression tests
- loading, empty, error, partial results and retry;
- provider status does not expose secret or internal account data;
- source attribution present where required;
- Save/Tracker/Apply existing flows preserved;
- no demo fallback on provider failure;
- light/dark mode unchanged;
- mobile/desktop layouts unchanged.

## Manual acceptance queries
Run same queries across all three providers:
1. Software Developer — Pimpri-Chinchwad
2. Python Developer — Pune
3. React Developer — Pune
4. Entry-level Full Stack Developer — India
5. Java Developer — Pune
6. Data Analyst — Pune
7. Remote Frontend Developer — India

Capture timestamp, exact request parameters, response time, raw/valid result counts, sampled accuracy, freshness, duplicates, quota before/after, and terms notes.

## Release gate
Do not mark the workstream complete if:
- secrets are exposed;
- provider terms are unresolved;
- quota can be exceeded by concurrent requests;
- the UI shows fabricated fields;
- one provider outage breaks all search;
- deduplication discards distinct jobs;
- the existing application build or core dashboard regression fails.

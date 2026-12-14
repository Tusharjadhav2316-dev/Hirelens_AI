# Sprint 12 — Multi-Provider Job Discovery & Intelligent Interview Trainer

**Duration:** 14 working days. Days 1–7: Job Search. Days 8–14: Interview Trainer.
**Planning status:** Updated architecture proposal. Day 1 remains audit-only and must finish before Day 2 begins.
**Provider strategy:** JSearch + Indeed third-party API + Glassdoor third-party API. All three are independent candidate providers. There is no permanent primary/backup designation.

## 1. Product objective

Build a real-data Job Search experience that can query all eligible providers, compare their coverage and quality, merge and deduplicate results, rank them against user preferences, and manage each provider's quota independently. The system must not make users wait for a slow provider when useful results are already available.

## 2. Provider identifiers supplied by the project owner

| Provider | RapidAPI host | Intended role |
|---|---|---|
| JSearch | `jsearch.p.rapidapi.com` | Independent provider |
| Indeed third-party API | `indeed12.p.rapidapi.com` | Independent provider |
| Glassdoor third-party API | `glassdoor-real-time.p.rapidapi.com` | Independent provider |

These hostnames identify the configured RapidAPI products, not proof of active subscription, endpoint correctness, India coverage, data freshness, permission to cache, or result accuracy. Those are Day 2–3 verification tasks.

Do not use Adzuna. The prior Adzuna-only architecture is superseded.

## 3. Non-negotiable product rules

1. All three providers must be evaluated independently using the same benchmark queries.
2. Do not designate one provider as a permanent primary or another as backup.
3. Query eligible providers concurrently where quota and latency policy permit.
4. Provider failures must not fail the whole search if other providers return usable results.
5. Do not wait indefinitely for the slowest provider. Define a response deadline and support late-result enrichment only if the current UI architecture can safely support it.
6. Do not call providers after their internal quota budget is exhausted.
7. Never fabricate job data, salaries, posting dates, location precision, employer details, or application status.
8. Preserve source attribution and original job URLs.
9. Respect each provider's terms, rate limits, display rules, caching restrictions, and attribution requirements.
10. Keep the existing Sprint 11 UI and current application functionality. No redesign.
11. Do not modify code during Day 1 audit.
12. Do not start Day 2 until the owner has reviewed and approved Day 1 evidence.

## 4. Revised 14-day schedule

| Day | Workstream | Deliverable |
|---|---|---|
| 1 | Job Search | Repository audit and baseline evidence; audit only |
| 2 | Job Search | Three API contract probes, credentials/config readiness, provider test harness |
| 3 | Job Search | Same-query benchmark, coverage/accuracy/freshness/latency/quota/terms decision |
| 4 | Job Search | Three provider adapters and canonical normalization |
| 5 | Job Search | Concurrent orchestrator, deadline, partial results, ranking and deduplication |
| 6 | Job Search | Quota manager, caching where permitted, provider health/circuit breaker |
| 7 | Job Search | Existing UI integration, saved jobs/tracking integration checks, regression and acceptance |
| 8 | Interview Trainer | Existing session engine audit |
| 9 | Interview Trainer | Canonical session configuration and server-authoritative lifecycle |
| 10 | Interview Trainer | Technical and HR/behavioral strategies |
| 11 | Interview Trainer | Aptitude and logic engine |
| 12 | Interview Trainer | Company-specific and custom modes |
| 13 | Interview Trainer | Personalization, follow-ups and measured reporting |
| 14 | Interview Trainer | Integration QA and acceptance |

Days 8–14 retain their original detailed plans and architecture unless a later owner-approved change is made.

## 5. Definition of a successful multi-provider search

A search is successful when:
- At least one eligible provider returns a valid response, including a legitimate empty result.
- Valid results are normalized without losing source provenance.
- Duplicates are handled without deleting distinct vacancies.
- Results are ranked according to explicit user preferences.
- Provider errors and partial coverage are visible in telemetry and appropriately represented in UI.
- No provider quota or terms are breached.
- The response meets the agreed latency target.

## 6. Provider selection is dynamic, not a permanent fallback chain

The orchestrator may choose a subset of providers for each search based on:
- Provider health and recent error rate.
- Remaining monthly/daily quota.
- User's job title, location, employment type and remote preference.
- Measured coverage for the relevant geography and query category.
- Historical relevance and freshness for that search segment.
- Cost/plan restrictions and provider terms.

The selection policy must remain explainable and testable. Do not use opaque AI decisions to decide quota spending.

## 7. Sprint boundaries

In scope: real job search integrations, benchmark, orchestration, normalization, deduplication, ranking, quota management, permitted caching, existing job UI wiring, and the unchanged Interview Trainer workstream.

Out of scope: Adzuna, payments, UI redesign, fabricated job data, automatic employer applications, scraping outside the contracted API, bypassing provider limits, and changing Days 8–14 without approval.

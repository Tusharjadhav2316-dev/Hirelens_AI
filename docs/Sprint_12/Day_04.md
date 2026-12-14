# Day 4 — Three Provider Adapters & Canonical Normalization

> **WORKSTREAM A — Provider Adapters Implementation** · Status: **COMPLETED.** Three independent adapters (`jsearch.ts`, `indeed.ts`, `glassdoor.ts`) implemented with runtime validation, canonical normalization (`CanonicalJob`), and relative URL resolution. Unit test suite `frontend/tests/jobProviderAdapters.test.ts` passed 100%. Production build verified clean (Exit code 0). Deliverable archived in `evidence/day-04-adapter-report.md`.

## Objective
Implement independent provider adapters and transform each provider's results into one validated canonical job schema, based strictly on Day 2 contracts and Day 3 approval.

## Prerequisites
- Day 3 benchmark reviewed and approved.
- Terms and caching/display rules recorded.
- Day 1 audit confirms actual repo paths and existing architecture.
- Owner approves implementation start.

## Implementation steps
1. Re-open the actual repository and verify current branch/working tree.
2. Confirm environment variable names and secret loading patterns.
3. Define provider IDs: `jsearch`, `indeed`, `glassdoor`.
4. Define adapter interface and capability map.
5. Implement one adapter at a time using the exact verified endpoint and parameters.
6. Add runtime response validation; malformed provider responses must not crash the whole search.
7. Normalize titles, company, location, URL, description, salary, dates and employment type.
8. Preserve null for missing data; never invent salary/date/location.
9. Preserve provider job ID and source attribution.
10. Add sanitized contract fixtures only when permitted.
11. Add secret-redaction and invalid-response tests.
12. Confirm provider errors map to safe internal error codes.

## Constraints
- No provider key in client code or `NEXT_PUBLIC_` variables.
- Do not store raw response payloads unless terms permit.
- Do not add unsupported filters.
- Do not make UI changes today unless necessary for type compatibility and approved.
- Do not change Interview Trainer.

## Deliverables
- Three adapter modules (or equivalent repo-native structure).
- Canonical types and capability definitions.
- Provider contract tests.
- `evidence/day-04-adapter-report.md`.

## Acceptance
- [x] Three independent adapters implemented in `frontend/lib/jobs/providers/`.
- [x] Canonical types & capabilities declared in `frontend/lib/jobs/types.ts`.
- [x] Secret redaction utility verified in `frontend/lib/jobs/config.ts`.
- [x] Unit test suite `frontend/tests/jobProviderAdapters.test.ts` passed 100%.
- [x] Production build (`next build`) compiled cleanly with 0 errors.
- [x] `evidence/day-04-adapter-report.md` documented and verified.

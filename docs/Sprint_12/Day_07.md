# Day 7 — Job Search UI Integration, Regression & Workstream A Acceptance

> **WORKSTREAM A — API Route, Live UI Integration & Acceptance** · Status: **COMPLETED (Automated Gates Passed; Owner Browser QA Pending).** Implemented authenticated `POST /api/jobs/search`, `uiMapper.ts`, evidence-gated match scoring, `"Link Opened"` vs `"Applied"` tracking, persistent saved snapshots, partial/error/loading/empty/retry states, and removed `DEMO_JOB_LISTINGS` from production UI. All 4 Sprint 12 test suites, ESLint (0 errors), `tsc --noEmit`, `next build --webpack` (35/35 routes), client bundle secret scan, and live server HTTP probes passed. Reports archived in `evidence/workstream-a-acceptance-report.md` and `evidence/day-07-owner-review.md`.

## Objective
Connect the multi-provider backend to the existing Job Search UI and complete end-to-end verification without redesigning the Sprint 11 interface.

## Prerequisites
- Days 1–6 evidence reviewed.
- Three provider adapters and orchestrator approved.
- Quota and terms controls operational.
- Existing UI and persistence paths confirmed from Day 1 audit.

## Implementation steps
1. Re-read current Job Search page/components and use existing patterns.
2. Remove demo data from production flow only after real API path is operational.
3. Wire search filters to the normalized backend request.
4. Represent unsupported filters clearly.
5. Add loading, empty, error, partial-results and retry states.
6. Display source attribution and provider identity as required.
7. Show location accurately: exact locality, nearby city, remote or unknown.
8. Display salary/date only when supplied; label estimates.
9. Show match score only when calculated with sufficient evidence; otherwise show unavailable.
10. Preserve saved jobs and application tracking, using existing approved persistence design.
11. Ensure opening external job link records `Link Opened`, not `Applied`.
12. Run full unit/integration/build/lint checks.
13. Run the seven benchmark queries in the integrated UI.
14. Test one provider disabled, one provider quota exhausted, one provider timing out, all providers empty, and all providers failing.
15. Test desktop/mobile and light/dark.
16. Produce acceptance report and unresolved defect list.

## Deliverables
- Integrated Job Search.
- UI and backend regression evidence.
- `evidence/workstream-a-acceptance-report.md`
- `evidence/day-07-owner-review.md`

## Acceptance gate
Do not claim Workstream A complete if provider terms, quota enforcement, source accuracy, error isolation, or existing UI regressions remain unresolved. Present evidence to the owner for approval before Day 8.

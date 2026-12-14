# Sprint 12 Documentation Index & Change Log

## Core documents
- `00_Sprint_12_Master_Plan.md` — authoritative 14-day plan.
- `01_Repository_Audit.md` — initial source audit; re-verify against current checkout.
- `02_Provider_Research_and_Decision.md` — three-provider verification and benchmark.
- `03_Job_Search_Architecture.md` — multi-provider architecture.
- `04_Interview_Trainer_Architecture.md` — retained Interview Trainer design.
- `05_API_Contracts_and_Data_Models.md` — provider-independent contracts.
- `06_Testing_and_QA_Strategy.md` — test strategy.
- `07_Architecture_Decision_Records.md` — updated ADRs.
- `08_Risks_Dependencies_Open_Questions.md` — risks and owner decisions.
- `09_Sprint_Acceptance_Checklist.md` — acceptance gates.
- `10_Index_and_Change_Log.md` — this file.
- `Day_01.md` … `Day_14.md` — daily execution instructions.

## Change log
### Multi-provider amendment
- Removed Adzuna from the Sprint 12 provider strategy.
- Removed single-primary/backup assumptions.
- Added JSearch, Indeed third-party RapidAPI and Glassdoor third-party RapidAPI as independent candidate providers.
- Added Day 2 API contract verification and Day 3 same-query benchmark.
- Added bounded parallel orchestration, partial results, source provenance, deduplication and independent quota management.
- Preserved Days 8–14 Interview Trainer scope.
- Preserved Day 1 audit-only and approval gate.
- Earlier provider quota figures are provisional until verified in the owner's RapidAPI dashboard.

### Execution progress log
- **Days 1–4:** COMPLETED with archived evidence (`baseline-test-report.md`, `day-02-*.md`, `day-03-*`, `day-04-adapter-report.md`).
- **Day 5:** COMPLETED — `JobOrchestrator`, conservative deduplication with seniority guard & HTML sanitization, deterministic strict-locality ranking, calibrated `10s/11s` deadlines, bounded concurrency, and circuit-breaker error tracking verified via unit tests, ESLint, `tsc --noEmit`, and live 3-provider E2E test (`evidence/day-05-orchestration-report.md`).
- **Day 6:** COMPLETED — Atomic `ProviderQuotaManager` (`175`/`20`/`180` monthly budgets, Firestore + In-Memory stores, RapidAPI header reconciliation), terms-aware `JobSearchCache` (6h fresh / 24h stale), `closed`/`open`/`half_open` circuit breaker with single recovery probe, bounded 1x transient retry, per-user rate limiter (`rateLimit.ts`), and admin-safe telemetry verified via `jobQuotaReliability.test.ts`, ESLint, `tsc --noEmit`, and live E2E cache test (`evidence/day-06-quota-reliability-report.md`).
- **Day 7:** COMPLETED (Automated Gates Passed; Owner Browser QA Pending) — Implemented authenticated `POST /api/jobs/search`, `uiMapper.ts`, evidence-gated match scoring, `"Link Opened"` vs `"Applied"` tracking, persistent saved-job snapshots, partial/error/loading/empty/retry states, and removed `DEMO_JOB_LISTINGS` from production UI. Verified with 4 Sprint 12 suites, ESLint (0/0), `tsc --noEmit` (0), `next build --webpack` (35/35 routes), `.next/static` secret scan, and live server HTTP probes (`evidence/workstream-a-acceptance-report.md`, `evidence/day-07-owner-review.md`).
- **Days 8–14:** Workstream B (Interview Trainer) pending owner Workstream A sign-off before starting Day 8.

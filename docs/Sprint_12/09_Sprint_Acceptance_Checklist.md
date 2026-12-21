# Sprint 12 Acceptance Checklist

## Workstream A — Multi-Provider Job Search (Days 1–7)

### Provider verification
- [x] JSearch subscription and actual quota verified.
- [x] Indeed third-party subscription and actual quota verified.
- [x] Glassdoor third-party subscription and actual quota verified.
- [x] Exact endpoint/method/parameters documented for each.
- [x] India coverage tested for all.
- [x] Pimpri-Chinchwad/Pune coverage benchmarked.
- [x] Accuracy/freshness samples documented.
- [x] Latency and provider overlap measured.
- [x] Terms for display, attribution, storage and caching reviewed.
- [x] No provider marked successful without live test evidence.

### Engineering
- [x] Three independent adapters.
- [x] Common validated request/result contracts.
- [x] Bounded concurrent orchestrator.
- [x] Per-provider timeout and error isolation.
- [x] Partial results supported.
- [x] Deduplication preserves source provenance.
- [x] Ranking is deterministic and explainable.
- [x] Unsupported filters are disclosed.
- [x] Per-provider quota ledger and hard stop.
- [x] Cache only where terms permit.
- [x] Circuit breaker and safe retry policy.
- [x] No secrets in client bundle, logs or docs.
- [x] Existing Job Search UI preserved.
- [x] Existing saved jobs/application tracker functionality preserved.
- [x] No demo fallback on real provider failure.
- [x] Build, lint, tests and manual acceptance documented. *(Automated build `--webpack`, lint, all 4 Sprint 12 suites, and live Chrome E2E walkthrough verified.)*

### Product honesty
- [x] Missing salary/date/company fields remain unavailable.
- [x] No invented "active" status.
- [x] No fabricated match percentage.
- [x] External link open is not labelled Applied.
- [x] Source attribution retained.

## Workstream B — Interview Trainer (Days 8–14)
- **Architecture Approved:** [x] Complete (`ADR-12-08`..`ADR-12-15` in `07_Architecture_Decision_Records.md`)
- **Implemented:** [x] Complete (Days 8–13 implemented across `agent-service` and `frontend`)
- **Automated Tests Passed:** [x] Complete (`204/204` Python `pytest`, `interviewDay14AcceptanceMatrix.test.ts` `5/5`, `36/39` pre-existing+Sprint12 TS suites passing with only 3 pre-existing Day 8 direct-call React test harness failures unchanged, `0` ESLint errors on Sprint 12 runtime/test code, `next build --webpack` `35/35` routes, `tsc --noEmit` `0` errors, `0` bundle secret leaks) — see `evidence/workstream-b-acceptance-report.md` and `evidence/unresolved-defects.md`
- **Live Voice STT/TTS QA (`AC-B39`):** [ ] **BLOCKED** (`SPEECH_PROVIDER_API_KEY` absent from `frontend/.env.local`; typed flows, route bounds, and `NullSpeechProvider` fallback passed)
- **Manual Browser QA Passed (Workstream B):** [ ] Pending owner interactive walkthrough (`Day_14.md` §12)
- **Deployment Verified:** [ ] Pending owner staging/production deployment verification

## Final release gate
- [x] Workstream A (Job Search Days 1–7) live browser QA & push (`dc3acc8`) verified; owner Day 7 sign-off logged (`evidence/day-07-owner-review.md`).
- [ ] Day 14 owner review and approval (Workstream B Chrome walkthrough + BLOCKED voice acknowledgement).
- [x] Zero unresolved critical/blocker security, key-leak, quota, terms, or data-integrity issue (`evidence/unresolved-defects.md`).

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
Use the original Interview Trainer acceptance criteria and Day 8–14 documents unchanged. Confirm each item with evidence and report any blocked work honestly.

## Final release gate
- [ ] Day 7 owner review and approval.
- [ ] Day 14 owner review and approval.
- [ ] No unresolved critical security, quota, terms or data-integrity issue.

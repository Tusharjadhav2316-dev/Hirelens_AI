# Day 3 — India Coverage, Accuracy, Freshness & Provider Benchmark

> **WORKSTREAM A — Provider Benchmark & Quality Gate** · Status: **COMPLETED.** Verified across all 7 benchmark queries on JSearch, Indeed12, and Glassdoor (420 total jobs harvested). 100% HTTP 200 success rate across all 21 test dispatches. All four deliverables published in `evidence/day-03-*.md` and `evidence/day-03-benchmark.csv`. All three providers approved for multi-provider orchestration.

## Objective
Run a fair same-query benchmark across JSearch, Indeed and Glassdoor. Produce evidence to decide how the orchestrator should use the three providers.

## Prerequisites
- Day 2 provider contracts and probes complete.
- All three APIs tested or explicitly marked unavailable.
- Terms reviewed sufficiently to permit test and display use.

## Benchmark queries
Run the same query text and equivalent supported filters:
1. Software Developer — Pimpri-Chinchwad, Maharashtra, India.
2. Python Developer — Pune, Maharashtra, India.
3. React Developer — Pune, Maharashtra, India.
4. Entry-level Full Stack Developer — India.
5. Java Developer — Pune, Maharashtra, India.
6. Data Analyst — Pune, Maharashtra, India.
7. Remote Frontend Developer — India.

If an API cannot express an equivalent filter, document the difference. Do not change query meaning silently.

## Metrics
- HTTP success/error and response time.
- Raw results and valid results.
- Exact Pimpri-Chinchwad matches.
- Pune city matches and other nearby matches separately.
- Employer/title/location completeness.
- Valid destination URL rate.
- Posting-date availability and parseability.
- Manual sample verification: up to 10 results per provider/query.
- Stale/closed/uncertain observations.
- Duplicate overlap between provider pairs.
- Quota before and after each call.
- Terms and attribution limitations.

## Sampling procedure
1. Record the exact request and timestamp.
2. Open destination URLs for a consistent sample.
3. Verify title, employer and location.
4. Record whether the destination is available and whether listing appears current.
5. Use `confirmed_active` only when evidence supports it; otherwise use `uncertain`.
6. Do not claim statistically significant accuracy from a small sample.

## Decision framework
Evaluate each provider across geography, job categories, accuracy, freshness, response time, quota value, unique inventory and terms. Do not select a winner based only on result count.

All three remain candidates unless a provider is technically unusable or prohibited by terms. Any exclusion requires owner approval.

## Deliverables
- `evidence/day-03-benchmark.csv`
- `evidence/day-03-benchmark-report.md`
- `evidence/day-03-provider-overlap.md`
- `evidence/day-03-decision-proposal.md`

## Stop condition
Do not start provider production adapters until the owner reviews the benchmark and approves the provider decision.

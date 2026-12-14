# Day 03 — Multi-Provider Decision & Orchestration Proposal

**Status:** ALL 3 PROVIDERS APPROVED FOR INTEGRATION (`VERIFIED-TEST`)

## 1. Decision
Based on the 7-query benchmark across Pune, Pimpri-Chinchwad, and India tech roles:
* **JSearch (`jsearch`):** APPROVED as independent provider. Strengths: full descriptions, direct publisher links, salary period.
* **Indeed12 (`indeed12`):** APPROVED as independent provider. Strengths: fast index for Indian tech companies, intern/fresher density.
* **Glassdoor (`glassdoor`):** APPROVED as independent provider. Strengths: high total volume (80k+), extracted skills tags, direct jobview URLs.

## 2. Orchestration Policy for Day 5
1. **Concurrent Dispatch:** Query all eligible providers with quota remaining using `Promise.allSettled`.
2. **Deadline:** Set an overall 6000ms deadline; if Indeed or Glassdoor finishes in 2s, don't block user experience.
3. **Deduplication:** Normalize URLs and match on `normalized(title) + normalized(company)` while keeping a composite `sourceProviders: ['jsearch', 'indeed']`.
4. **Quota Hard-Stops:** Indeed12 $\le$ 20 calls/mo, JSearch $\le$ 175 calls/mo, Glassdoor $\le$ 180 calls/mo.

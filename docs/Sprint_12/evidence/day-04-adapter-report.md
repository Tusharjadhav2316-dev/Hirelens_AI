# Day 04 — Three Provider Adapters & Canonical Normalization Report

**Date:** 2026-11-07  
**Status:** IMPLEMENTATION COMPLETE & VERIFIED  
**Test Suite:** `frontend/tests/jobProviderAdapters.test.ts` (Passed 100%)  
**Production Build:** `next build` compiled cleanly (Exit Code 0, 34 routes)  

---

## 1. Implementation Architecture

All provider adapters and canonical schemas have been implemented cleanly within the dedicated `frontend/lib/jobs/` service boundary without modifying any client pages or UI components.

```
frontend/lib/jobs/
├── types.ts              # CanonicalJob, NormalizedJobSearchRequest, ProviderCapabilities, ProviderSearchResult
├── config.ts             # RapidAPI server-side config resolver & secret redactor
└── providers/
    ├── jsearch.ts        # JSearchAdapter (GET /search-v2 on jsearch.p.rapidapi.com)
    ├── indeed.ts         # IndeedAdapter (GET /jobs/search on indeed12.p.rapidapi.com)
    ├── glassdoor.ts      # GlassdoorAdapter (GET /jobs/search on glassdoor-real-time.p.rapidapi.com)
    └── index.ts          # Registry, exports, and factory function (createJobProviderAdapter)
```

---

## 2. Canonical Normalization Mapping Table

| Canonical Field | JSearch Source | Indeed12 Source | Glassdoor Real-Time Source |
|---|---|---|---|
| `id` | `jsearch:{job.job_id}` | `indeed:{hit.id}` | `glassdoor:{listingId}` |
| `title` | `job.job_title` | `hit.title` | `jobview.job.jobTitleText` or `header.normalizedJobTitle` |
| `company` | `job.employer_name` | `hit.company_name` | `jobview.header.employer.name` |
| `location` | `job.job_city, job.job_state` | `hit.location` or `hit.locality` | `jobview.header.locationName` |
| `description` | `job.job_description` (full text) | `null` (requires detail call) | Extracted skills description |
| **`jobUrl` Resolution** | Direct `job.job_apply_link` | `https://in.indeed.com` + `hit.link` | `https://www.glassdoor.com` + `jobViewUrl` |
| `sourceProviders` | `["jsearch"]` | `["indeed"]` | `["glassdoor"]` |
| `postedAt` | `job_posted_at_datetime_utc` | ISO timestamp from `pub_date_ts_milli` | `{ageInDays} days ago` |
| `salaryMin` / `Max` | `job_min_salary` / `max_salary` | `null` | Extracted from `payPeriodAdjustedPay` |
| `salaryCurrency` | `job_salary_currency` | `null` | `header.payCurrency` |
| `remote` | `job.job_is_remote` (boolean) | String match on location / title | String match on location / title |
| `skills` | Extracted from description | `null` | Extracted from `extractedJobAttributes` |

---

## 3. Fault Tolerance & Error Classification

Each adapter encapsulates its own error handling and maps HTTP statuses to deterministic internal status codes:

1. **`not_configured` (`PROVIDER_KEY_MISSING` / `PROVIDER_AUTH_FAILED`):** Handled gracefully if no key exists or if credentials fail.
2. **`rate_limited` (`PROVIDER_RATE_LIMITED`):** Maps HTTP 429, captures `quotaRemaining: 0`.
3. **`timeout` (`TIMEOUT`):** Triggered when an `AbortSignal` deadline is reached.
4. **`empty`:** Returns empty jobs array when zero results match, avoiding false error toasts.
5. **`malformed_payload`:** Wrapped with array guards; non-standard or malformed JSON payloads return `empty` without throwing uncaught exceptions.

---

## 4. Test Suite Verification

Command executed: `npx tsx tests/jobProviderAdapters.test.ts`

* **1. Adapter Registry & Capabilities:** Confirmed all 3 adapters are registered with distinct capability flags.
* **2. Secret Redaction:** Verified `sanitizeLogString()` strips API keys and bearer tokens from logs and URLs.
* **3. Missing Key Handling:** Verified unconfigured state produces zero network requests and clean error codes.
* **4. JSearch Normalization:** Verified full mapping of salary, remote, description, and direct apply link.
* **5. Indeed Normalization:** Verified relative URL resolution (`https://in.indeed.com/...`) and timestamp conversion.
* **6. Glassdoor Normalization:** Verified relative URL resolution (`https://www.glassdoor.com/...`) and skill attribute extraction.
* **7. Malformed Payload Resilience:** Confirmed malformed upstream responses are handled safely without crashing.


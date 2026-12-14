# Provider Research & Verification Plan — JSearch, Indeed, Glassdoor

## 1. Current project inputs

The owner supplied these RapidAPI hosts:

- JSearch: `jsearch.p.rapidapi.com`
- Indeed third-party API: `indeed12.p.rapidapi.com`
- Glassdoor third-party API: `glassdoor-real-time.p.rapidapi.com`

The owner reports access to free/basic limits. Exact active plan entitlements must be checked in the owner's RapidAPI dashboard. Do not treat published marketing pages or an earlier estimate as proof of the account's remaining quota.

## 2. Evidence labels

Use these labels in all provider reports:
- `VERIFIED-CONFIG`: host/endpoint/parameter found in the owner's actual RapidAPI product page or dashboard.
- `VERIFIED-TEST`: successful live API call using the owner's subscription.
- `VERIFIED-TERMS`: current provider terms reviewed and relevant use permitted.
- `NOT-VERIFIED`: not yet proven.
- `FAILED`: test performed and failed, with exact error evidence.
- `INFERRED`: plausible but not confirmed.

Never mark a provider `VERIFIED-TEST` based only on a screenshot of its listing page.

## 3. Quota assumptions to verify, not hardcode

Previous pricing-page inspection suggested Basic limits of approximately:
- JSearch: 200 requests/month
- Indeed: 200 requests/month
- Glassdoor: 100 requests/month

These figures are provisional planning inputs only. On Day 2, record the actual plan name, quota window, request limit, overage behaviour, reset date, and dashboard remaining quota for each subscription. The implementation must read response headers where available and maintain a conservative internal ledger. Never assume an API will reject requests before billing.

## 4. Day 2 provider contract discovery

For each provider, capture:
1. Exact RapidAPI product title and publisher.
2. Exact host.
3. Endpoint path and HTTP method.
4. Required headers (names only; never values).
5. Required query/body parameters.
6. Pagination mechanism and maximum page size.
7. Location/country parameters and accepted values.
8. Job type, remote, experience, salary and date filters supported.
9. Response schema and error formats.
10. Rate-limit headers.
11. Free plan quota and reset window.
12. Terms covering display, attribution, caching, storage, redistribution and derived data.

Do not guess endpoint paths or parameters from another provider's API. Use each provider's current RapidAPI documentation and its "Test Endpoint" tool.

## 5. Day 3 benchmark matrix

Run identical search cases against all three APIs:
- Software Developer — Pimpri-Chinchwad, Maharashtra, India
- Python Developer — Pune, Maharashtra, India
- React Developer — Pune, Maharashtra, India
- Entry-level Full Stack Developer — India
- Java Developer — Pune, Maharashtra, India
- Data Analyst — Pune, Maharashtra, India
- Remote Frontend Developer — India

For each provider/query record:
- HTTP status and provider error.
- Response time (milliseconds).
- Number of raw results.
- Number of valid jobs after validation.
- Number with a working destination URL.
- Number with employer, title and location populated.
- Number with a parseable posting date.
- Number that appear stale/closed when manually sampled.
- Exact-locality matches vs nearby-city matches.
- Duplicate overlap with other providers.
- Remaining quota before/after test.
- Terms/caching/attribution notes.

Use the same query wording and equivalent supported filters. If a provider cannot express a filter, record that limitation; do not silently change the test.

## 6. Accuracy sampling

For each provider, sample up to 10 results per query (or all if fewer):
- Open the destination URL.
- Confirm title and employer match.
- Confirm the location is not misrepresented.
- Record whether the job appears active, expired, removed or uncertain.
- Do not claim that a listing is open based only on API presence.
- Record the sample size and verification date.
- Do not overstate statistical confidence from a small sample.

## 7. Provider overlap and independence

JSearch may aggregate listings that also appear on other job platforms. The benchmark must measure overlap. Keep a `sourceProviders[]` list for a deduplicated listing so source provenance is not lost. Never assume three API products mean three completely independent inventories.

## 8. Day 3 decision

Do not discard a provider solely because one query returns zero. Decide using overall evidence across the benchmark:
- Does it work for India?
- Does it return usable results for target locations?
- Is the data sufficiently accurate and fresh?
- Is latency acceptable?
- Are quota and plan terms compatible with the product?
- Is display/attribution/caching permitted?
- Does it add unique useful listings compared with the other two?

All three remain integration candidates until the Day 3 gate. If a provider fails terms or technical requirements, document the failure and request owner approval before excluding it. No silent provider substitution.

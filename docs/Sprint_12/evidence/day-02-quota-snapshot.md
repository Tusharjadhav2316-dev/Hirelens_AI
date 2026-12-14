# Day 02 — Provider Quota & Rate Limit Snapshot

**Date:** 2026-11-06  
**Source:** RapidAPI Response Headers & Account Verification  

---

## 1. Verified Header Snapshot

### 1.1 Indeed12 (`indeed12.p.rapidapi.com`)
* `x-ratelimit-requests-limit`: **25** requests
* `x-ratelimit-requests-remaining`: **23** requests remaining
* `x-ratelimit-rapid-free-plans-hard-limit-limit`: **500,000**
* `x-ratelimit-rapid-free-plans-hard-limit-remaining`: **499,998**
* `x-ratelimit-requests-reset`: **2,583,563** seconds (~29.9 days)

> **Analysis & Policy:** Indeed12 Basic plan limits requests to 25/month. To prevent unexpected overage charges on RapidAPI, the internal quota ledger must set a hard ceiling at **20 requests/month**, stopping outbound requests when reached and relying on Firestore cache and the other two providers.

---

### 1.2 Glassdoor Real-Time (`glassdoor-real-time.p.rapidapi.com`)
* `x-ratelimit-requests-limit`: **200** requests
* `x-ratelimit-requests-remaining`: **195** requests remaining
* `x-ratelimit-rapid-free-plans-hard-limit-limit`: **500,000**
* `x-ratelimit-rapid-free-plans-hard-limit-remaining`: **499,996**
* `x-ratelimit-requests-reset`: **2,583,870** seconds (~29.9 days)

> **Analysis & Policy:** Glassdoor provides a comfortable 200 requests/month on Basic. The internal budget should reserve a hard ceiling of **180 requests/month**.

---

### 1.3 JSearch (`jsearch.p.rapidapi.com`)
* **Observed Headers:** RapidAPI gateway headers returned `server: RapidAPI-0.0.63`, `x-rapidapi-version: 0.0.63`. Custom rate-limit headers are omitted by this upstream service.
* **RapidAPI Dashboard Policy:** Free tier standard is **200 requests/month**.
* **Internal Budget Ceiling:** Internal ledger will cap at **175 requests/month** with atomic Firestore increments.

---

## 2. Quota Ledger Architecture (Day 6 Prerequisite)

To ensure HireLens never exceeds quotas:
1. **Pre-flight Quota Reservation:** The orchestrator checks the monthly usage counter in Firestore (`jobSearchQuota/{provider}_{yyyy_mm}`) before dispatching outbound requests.
2. **Quota Isolation:** If Indeed12 exhausts its 20 calls, JSearch and Glassdoor continue operating without throwing errors.
3. **Cache Exemption:** Cache hits are served locally and do NOT decrement provider quotas.


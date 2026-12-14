# Day 02 — Live API Probe Results

**Date:** 2026-11-06  
**Test Environment:** Node.js v20+ Fetch Client, Windows local dev  
**RapidAPI Key:** Configured via `frontend/.env.local` (`[REDACTED length=50]`)  

---

## 1. Provider Probe Log

### 1.1 JSearch (`jsearch.p.rapidapi.com`)

| Probe | Endpoint URL | HTTP Status | Latency | Items Returned | Sample Data Found |
|---|---|---|---|---|---|
| Initial Legacy Test | `https://jsearch.p.rapidapi.com/search?query=software%20developer%20in%20India` | `404 Not Found` | 2384ms | 0 | `{"message":"Endpoint '/search' does not exist"}` |
| Active Search v2 Probe | `https://jsearch.p.rapidapi.com/search-v2?query=developer` | `200 OK` | 1850ms | 10 | `.Net Fullstack Developer at Wipro Limited` |
| **Locality Pune Probe** | `https://jsearch.p.rapidapi.com/search-v2?query=software%20developer%20in%20Pune&country=in&num_pages=1` | `200 OK` | 1420ms | 10 | `Software Engineer III (Fullstack) at Loopr AI (Pune)` |
| Missing Key Test | `https://jsearch.p.rapidapi.com/search-v2?query=test` (no key header) | `429 Too Many Requests` | 412ms | 0 | Gateway IP-rate limit enforced |

**Headers Captured:**
* `server`: `RapidAPI-0.0.63`
* `x-rapidapi-region`: `AWS - ap-southeast-1`
* `content-type`: `application/json`

---

### 1.2 Indeed12 (`indeed12.p.rapidapi.com`)

| Probe | Endpoint URL | HTTP Status | Latency | Items Returned | Sample Data Found |
|---|---|---|---|---|---|
| Broad Search Probe | `https://indeed12.p.rapidapi.com/jobs/search?query=software%20developer&locality=in` | `200 OK` | 7637ms | 20 | `SOFTWARE DEVELOPER- Fresher at Soranova Technologies` |
| Invalid Path Probe | `https://indeed12.p.rapidapi.com/jobsearch?keyword=test` | `404 Not Found` | 779ms | 0 | `{"message":"Endpoint '/jobsearch' does not exist"}` |
| **Locality Pune Probe** | `https://indeed12.p.rapidapi.com/jobs/search?query=software%20developer&location=Pune&locality=in` | `200 OK` | 2340ms | 20 | `Java Developer Intern at Infyco Technology (Pune, Maharashtra)` |
| Job Detail Probe | `https://indeed12.p.rapidapi.com/job/d58f533f017a275e?locality=in` | `200 OK` | 1190ms | 1 | Full description, `apply_url`, `salary`, `creation_date` |

**Headers Captured:**
* `x-ratelimit-requests-limit`: `25`
* `x-ratelimit-requests-remaining`: `23` (decremented as expected)
* `x-ratelimit-rapid-free-plans-hard-limit-limit`: `500000`
* `x-ratelimit-rapid-free-plans-hard-limit-remaining`: `499998`
* `x-ratelimit-requests-reset`: `2583563` seconds (~30 days)

---

### 1.3 Glassdoor Real-Time (`glassdoor-real-time.p.rapidapi.com`)

| Probe | Endpoint URL | HTTP Status | Latency | Items Returned | Sample Data Found |
|---|---|---|---|---|---|
| Missing Query Param | `https://glassdoor-real-time.p.rapidapi.com/jobs/search?keyword=software%20developer&location=India` | `200 OK` | 2086ms | 0 | `{ status: false, errors: { query: 'query is required' } }` |
| Correct Query Probe | `https://glassdoor-real-time.p.rapidapi.com/jobs/search?query=software%20developer&location=India` | `200 OK` | 2250ms | 30 | `totalJobsCount: 83180`, `AppMySite, Inc.` |
| **Locality Pune Probe** | `https://glassdoor-real-time.p.rapidapi.com/jobs/search?query=software%20developer&location=Pune` | `200 OK` | 1980ms | 30 | `totalJobsCount: 83132`, `Software & Security Developer` |

**Headers Captured:**
* `x-ratelimit-requests-limit`: `200`
* `x-ratelimit-requests-remaining`: `195`
* `x-ratelimit-rapid-free-plans-hard-limit-limit`: `500000`
* `x-ratelimit-rapid-free-plans-hard-limit-remaining`: `499996`
* `x-ratelimit-requests-reset`: `2583870` seconds (~30 days)

---

## 2. Summary Table Required by Day 2

| Provider | Host | Verified Endpoint | Parameter Names | Status | Latency | Results | Error Handled |
|---|---|---|---|---|---|---|---|
| **JSearch** | `jsearch.p.rapidapi.com` | `GET /search-v2` | `query`, `country`, `num_pages` | `200 OK` | ~1.4s | 10 jobs | Yes (404 on legacy `/search`, 429 on no key) |
| **Indeed12** | `indeed12.p.rapidapi.com` | `GET /jobs/search` | `query`, `location`, `locality` | `200 OK` | ~2.3s | 20 jobs | Yes (404 on bad path) |
| **Glassdoor** | `glassdoor-real-time.p.rapidapi.com` | `GET /jobs/search` | `query` (req), `location` | `200 OK` | ~2.0s | 30 jobs | Yes (`errors.query` validation captured) |


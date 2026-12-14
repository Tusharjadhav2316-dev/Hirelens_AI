# Day 02 — RapidAPI Provider Contracts Verification

**Verification Date:** 2026-11-06  
**Status:** ALL 3 PROVIDERS VERIFIED VIA LIVE API CONTRACT PROBES (`VERIFIED-TEST`)

---

## 1. Provider Contract Summary

| Dimension | JSearch | Indeed (Third-Party) | Glassdoor (Real-Time) |
|---|---|---|---|
| **RapidAPI Host** | `jsearch.p.rapidapi.com` | `indeed12.p.rapidapi.com` | `glassdoor-real-time.p.rapidapi.com` |
| **Search Endpoint** | `GET /search-v2` | `GET /jobs/search` | `GET /jobs/search` |
| **Detail Endpoint** | `GET /job-details` | `GET /job/{id}` | N/A (Embedded in `jobview`) |
| **Salary Endpoint** | `GET /estimated-salary` | N/A (In detail payload) | Embedded in `jobview.header` |
| **Required Headers** | `x-rapidapi-key`, `x-rapidapi-host` | `x-rapidapi-key`, `x-rapidapi-host` | `x-rapidapi-key`, `x-rapidapi-host` |
| **Primary Query Param** | `query` (e.g. `role in location`) | `query` & `location` & `locality` | `query` (mandatory) & `location` |
| **Country Filtering** | `country=in` (ISO-2) | `locality=in` | `location=India` / `location=Pune` |
| **Pagination** | `num_pages=1`, `cursor` | `page_id` / `next_cursor` | `page=1` / `paginationCursors` |
| **Verification State** | `VERIFIED-TEST` (200 OK) | `VERIFIED-TEST` (200 OK) | `VERIFIED-TEST` (200 OK) |

---

## 2. JSearch (`jsearch.p.rapidapi.com`) Contract Specification

* **Host:** `jsearch.p.rapidapi.com`
* **Discovery Note:** The legacy `/search` endpoint returns `404 Endpoint '/search' does not exist`. The active search endpoint is **`/search-v2`**.
* **Method:** `GET`
* **Request URL Pattern:**
  ```http
  GET https://jsearch.p.rapidapi.com/search-v2?query={query}&country={country}&num_pages=1 HTTP/1.1
  x-rapidapi-host: jsearch.p.rapidapi.com
  x-rapidapi-key: [REDACTED]
  ```
* **Supported Query Parameters:**
  * `query` (string, required): Free-form search string, e.g. `"software developer in Pune"`.
  * `country` (string, optional): ISO alpha-2 country code (`"in"` for India).
  * `num_pages` (integer, optional): Number of pages to pull (typically 1 for bounded requests).
  * `cursor` (string, optional): Deep pagination cursor.
* **Response Payload Shape (200 OK):**
  ```json
  {
    "status": "OK",
    "request_id": "uuid",
    "parameters": { "query": "...", "num_pages": 1, "country": "in" },
    "data": {
      "jobs": [
        {
          "job_id": "string",
          "job_title": "string",
          "employer_name": "string",
          "employer_logo": "https://... | null",
          "employer_website": "https://... | null",
          "job_publisher": "string",
          "job_employment_type": "string",
          "job_apply_link": "https://...",
          "job_apply_is_direct": false,
          "job_description": "string (full text)",
          "job_is_remote": false,
          "job_posted_at_datetime_utc": "ISO string",
          "job_city": "string",
          "job_state": "string",
          "job_country": "string",
          "job_min_salary": number | null,
          "job_max_salary": number | null,
          "job_salary_currency": "INR | USD | null",
          "job_salary_period": "YEAR | MONTH | HOUR"
        }
      ],
      "cursor": "string"
    }
  }
  ```

---

## 3. Indeed12 (`indeed12.p.rapidapi.com`) Contract Specification

* **Host:** `indeed12.p.rapidapi.com`
* **Method:** `GET`
* **Primary Search URL Pattern:**
  ```http
  GET https://indeed12.p.rapidapi.com/jobs/search?query={query}&location={location}&locality=in HTTP/1.1
  x-rapidapi-host: indeed12.p.rapidapi.com
  x-rapidapi-key: [REDACTED]
  ```
* **Supported Query Parameters:**
  * `query` (string, required): Job title/keyword, e.g. `"software developer"`.
  * `location` (string, optional): City or region, e.g. `"Pune"`.
  * `locality` (string, optional): Country domain identifier (`"in"` for India).
  * `page_id` (string, optional): Pagination identifier.
* **Search Response Shape (200 OK):**
  ```json
  {
    "count": 20,
    "hits": [
      {
        "id": "d58f533f017a275e",
        "title": "SOFTWARE DEVELOPER- Fresher",
        "company_name": "Soranova Technologies Private Limited",
        "locality": "in",
        "location": "Remote | Pune, Maharashtra",
        "link": "/job/d58f533f017a275e?locality=in",
        "pub_date_ts_milli": 1772331791767
      }
    ],
    "next_cursor": "string",
    "page_id": "0"
  }
  ```
* **Job Detail Endpoint (`/job/{id}?locality=in`):**
  * Provides: `apply_url`, `company`, `creation_date`, `description`, `expired`, `indeed_final_url`, `is_easy_apply`, `job_title`, `job_type`, `location`, `salary`.

---

## 4. Glassdoor Real-Time (`glassdoor-real-time.p.rapidapi.com`) Contract Specification

* **Host:** `glassdoor-real-time.p.rapidapi.com`
* **Method:** `GET`
* **Discovery Note:** Parameter is `query`, NOT `keyword`. Passing `keyword` returns `200` with `errors: { query: 'query is required' }`.
* **Request URL Pattern:**
  ```http
  GET https://glassdoor-real-time.p.rapidapi.com/jobs/search?query={query}&location={location} HTTP/1.1
  x-rapidapi-host: glassdoor-real-time.p.rapidapi.com
  x-rapidapi-key: [REDACTED]
  ```
* **Supported Query Parameters:**
  * `query` (string, required): Role title, e.g. `"software developer"`.
  * `location` (string, optional): City or country, e.g. `"India"` or `"Pune"`.
  * `page` (integer, optional): Page index.
* **Response Payload Shape (200 OK):**
  ```json
  {
    "status": true,
    "message": "Successful",
    "data": {
      "totalJobsCount": 83132,
      "jobListings": [
        {
          "jobview": {
            "job": {
              "jobTitleText": "Software Engineer",
              "listingId": 123456
            },
            "header": {
              "employer": { "name": "Company Name" },
              "locationName": "Pune",
              "jobViewUrl": "https://www.glassdoor.com/job-listing/...",
              "ageInDays": 5,
              "payCurrency": "INR",
              "payPeriod": "ANNUAL",
              "payPeriodAdjustedPay": { "p10": ..., "p50": ..., "p90": ... },
              "indeedJobAttribute": {
                "extractedJobAttributes": [
                  { "key": "...", "value": "JavaScript" },
                  { "key": "...", "value": "React" }
                ]
              }
            }
          }
        }
      ]
    }
  }
  ```


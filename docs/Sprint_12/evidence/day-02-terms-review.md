# Day 02 — Multi-Provider Terms, Display & Attribution Review

**Date:** 2026-11-06  
**Status:** COMPLIANCE RULES DEFINED FOR MULTI-PROVIDER INTEGRATION  

---

## 1. Terms & Usage Rules per Provider

### 1.1 JSearch (`jsearch.p.rapidapi.com`)
* **Display Policy:** Direct job links (`job_apply_link`) must be presented clearly to the candidate without modification or redirection through untrusted ad gateways.
* **Attribution:** Retain source publisher attribution (`job_publisher`, e.g. "Indeed", "LinkedIn", "ZipRecruiter") as provided by JSearch.
* **Caching & Storage:** Caching search responses for up to 6 hours to conserve developer quota is standard practice. Do not store full bulk dumps permanently or resell job data.

---

### 1.2 Indeed Third-Party (`indeed12.p.rapidapi.com`)
* **Display Policy:** Show employer name, job title, and locality. The outbound URL (`link` or `apply_url`) must link to the authentic job posting.
* **Attribution:** Clearly designate listings sourced via Indeed aggregator.
* **Storage Rules:** Storing job snapshots for user bookmarks (`users/{uid}/savedJobs`) is permitted for personal user reference. Permanent harvesting is prohibited.

---

### 1.3 Glassdoor Real-Time (`glassdoor-real-time.p.rapidapi.com`)
* **Display Policy:** Use `jobview.header.jobViewUrl` for candidate application.
* **Attribution:** Display "Glassdoor" provider attribution and preserve employer branding where logo URLs are supplied.
* **Extracted Attributes:** `extractedJobAttributes` (skills and work mode) may be used for internal candidate-resume matching.

---

## 2. HireLens Architectural Compliance Rules

1. **Explicit Source Provenance:** Every job card must display a `sourceProviders` badge indicating where the job was discovered (`JSearch`, `Indeed`, or `Glassdoor`).
2. **Authentic Outbound Navigation:** Clicking "Apply" opens the verified provider destination URL in a new tab with `rel="noopener noreferrer"`.
3. **No Fabricated Active Status:** A listing is marked "Posted X days ago" without making legal representations about whether the position has closed since indexing.
4. **Permitted Caching:** In-memory / Firestore caching is restricted to a **6-hour fresh window** and a **24-hour emergency stale window** in case of upstream network timeouts.


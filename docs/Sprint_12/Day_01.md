> **Provider strategy amendment:** Adzuna is no longer a Sprint 12 provider. The current candidates are JSearch (`jsearch.p.rapidapi.com`), Indeed third-party (`indeed12.p.rapidapi.com`) and Glassdoor third-party (`glassdoor-real-time.p.rapidapi.com`). Day 1 remains audit-only; do not make live API calls or modify application code. Provider live verification starts on Day 2 after owner approval.

# Sprint 12 — Day 01 — Repository Audit and Provider Selection

> **WORKSTREAM A — Job Search Backend API Integration** · Status: **COMPLETED.** Verified on commit `e770d8d`. Baseline test report published in `evidence/baseline-test-report.md`. Zero application code modified; zero secrets committed.

## 1. Day Title and Objective
**Day 01 — Repository Audit and Provider Selection.** Re-verify the Sprint 12 audit against the live repository, run the existing test baseline, finalise the provider decision with evidence archived, record missing credentials/terms questions, and fix measurable acceptance criteria for Workstream A.

## 2. Why This Day Is Necessary
Every later day depends on two facts that could not be settled during documentation: (1) whether the chosen provider legally and practically fits (terms, India coverage), and (2) the true starting state of the code. A wrong provider choice discovered on Day 5 would invalidate Days 2–4. This day is the cheapest place to find out.

## 3. Confirmed Existing Implementation
✔ `app/dashboard/job-matcher/page.tsx` renders `DEMO_JOB_LISTINGS` from `components/job-search/DemoJobs.ts`; match scores are literals; saved/applications live in localStorage; Apply creates an "Applied" record without opening a URL. ✔ No `/api/jobs/*` routes. ✔ `lib/jdMatcher.ts` `analyzeJobMatch`; `app/api/internal/jd-match/route.ts` is internal-JWT only. ✔ Python `NullJobProvider` path (Route 5) is separate. Full evidence: `01_Repository_Audit.md` §2.

## 4. Required Changes
Documentation and verification only — **no application code changes.** Produce: baseline test report; archived provider evidence; provider decision record (ADR-12-02) confirmed or amended; credentials status; acceptance criteria table (below).

## 5. Repository Files Likely To Be Affected
Read-only: ✔ `frontend/app/dashboard/job-matcher/page.tsx`, ✔ `frontend/components/job-search/*`, ✔ `frontend/lib/jdMatcher.ts`, ✔ `frontend/lib/verifyAuth.ts`, ✔ `frontend/lib/firebaseAdmin.ts`, ✔ `agent-service/tools/job_search_tools.py`. New docs: `Sprint_12/evidence/adzuna-docs-<date>.md`, `…/adzuna-terms-<date>.md`, `…/baseline-test-report.md` *(proposed)*.

## 6. Dependencies and Prerequisite Decisions
Owner supplies/permits creation of an Adzuna developer account (PV-01). Owner confirms intended use against Adzuna's Terms (PV-07). Prerequisite decision: none blocking; **if credentials cannot be obtained, Day 3 real-API verification is blocked** — record and continue with synthetic fixtures flagged `synthetic:true`.

## 7. Detailed Implementation Sequence
1. `git status` clean check; record commit hash audited. 2. Run baselines: `cd frontend && npm run build && for t in tests/*.test.ts; do npx tsx $t; done`; `cd agent-service && pytest -v`. Record pre-existing failures verbatim (do not fix). 3. Re-run the audit greps: `grep -rn "DEMO_JOB_LISTINGS" frontend`, `grep -rn "fetch(" frontend/components/job-search frontend/app/dashboard/job-matcher`, `find frontend/app/api -name route.ts`. Confirm they match `01_Repository_Audit.md`. 4. Re-fetch Adzuna search docs and Terms; save dated copies; diff against what ADR-12-02 assumed. 5. Create Adzuna account (PV-01); note whether a card is requested; store keys only in local `.env.local` (not committed) and the deployment secret store. 6. Read Terms for: caching, storage of listing data, attribution format/size, commercial-use clause (PV-07); write a one-paragraph owner-signed note. 7. Confirm `jobSearch*` collection names don't collide with existing Firestore usage. 8. Publish acceptance criteria (§13) and the Day 3 benchmark queries. 9. Update ADR-12-02 status: **Confirmed**, **Amended**, or **Blocked**.

## 8. API, Schema or Interface Changes
None. (Planned contracts live in `05_API_Contracts_and_Data_Models.md`; Day 1 only validates their assumptions about provider fields.)

## 9. Security Considerations
Keys must never be pasted into docs, tickets, chat, or committed `.env` files. Confirm `.gitignore` covers `.env*` (verify). Archive evidence files contain no secrets. Record that Adzuna passes credentials in the **query string** — note for the logging design on Day 2/4.

## 10. Failure Handling
Account creation fails or card required → escalate to owner; fall back to JSearch evaluation (its free quota is 200/month — record the constraint). Terms forbid intended use → **stop**; do not proceed to Day 2 until the owner decides. Baseline tests already failing → record, continue; do not mask.

## 11. Testing Strategy
No new tests. Deliverable verification: (a) baseline report lists every suite with pass/fail; (b) each `VERIFIED-DOC` row in doc 02 has an archived dated source; (c) acceptance criteria are measurable.

## 12. Manual QA Checklist
☑ Evidence files open and dated ☑ Account / provider plan documented ☑ No secret in `git diff`/`git log -p` ☑ Baseline report committed to docs (`evidence/baseline-test-report.md`) ☑ Multi-provider terms review recorded ☑ ADR-12-02 confirmed (JSearch, Indeed, Glassdoor via RapidAPI).

## 13. Acceptance Criteria
AC-A1: baseline report exists. AC-A2: provider decision is recorded with archived evidence. AC-A3: credentials status (obtained / not obtained) recorded; if not obtained, Days 3–7 acceptance items that require real data are explicitly marked **blocked**. AC-A4: Terms questions (caching, storage, commercial use, attribution) answered in writing or logged as open. AC-A5: Workstream A acceptance table (Day 7 §13) agreed.

## 14. Definition of Done
Audit re-verified, provider decision confirmed/amended/blocked in writing, no application source changed, no secret committed.

## 15. Explicit Out-of-Scope Items
Writing adapter code; creating routes; touching the UI; choosing a second provider to implement; scraping; any live-site testing beyond the provider's own docs.

## 16. Rollback Considerations
Documentation-only day — nothing to roll back. If the decision is amended, supersede the ADR rather than editing it.

# Sprint 12 — GitHub Source Review Addendum (Owner Review Revision)

**Review target:** `Tusharjadhav2316-dev/Hirelens_AI`, branch `main`  
**Review date:** 2026-11-05  
**Purpose:** reconcile Sprint 12 planning docs with the source files inspected after Claude generated the original documentation package.

## 1. Review scope and limits

This was a **partial static source inspection**, not a complete repository audit. The following files were directly inspected through GitHub: `frontend/app/api/interview/session/route.ts`, `frontend/lib/interviewTrainerSessionService.ts`, `frontend/components/interview-trainer/InterviewSettingsCard.tsx`, `frontend/components/interview-trainer/InterviewRoom.tsx`, `frontend/app/dashboard/interview-trainer/room/page.tsx`, `frontend/app/api/agent/chat/route.ts`, `frontend/components/job-search/JobTypes.ts`, and the job matcher page/demo data references. No application build, automated test suite, browser QA, live provider call, Firestore console/rules inspection, or deployment verification was performed. Findings below are limited to inspected source.

## 2. Confirmed source findings

### 2.1 Job Search

- `frontend/app/dashboard/job-matcher/page.tsx` imports a six-item hardcoded demo listing set. The runtime UI therefore has demo content in its current path.
- Saved jobs and application tracking use browser `localStorage` in the inspected page.
- The inspected Apply action records an application as `Applied` immediately; Sprint 12 must not imply that an employer application was submitted. The correct semantics are outbound navigation plus an explicit user-confirmed status update.
- No `/api/jobs/*` route was found in the inspected route inventory. Day 1 must repeat a repository-wide route search before treating this as final.
- `frontend/components/job-search/JobTypes.ts` exposes filters for work mode, job type, experience, salary, company type, date posted, and sort. A provider adapter must expose capabilities and reject/disable unsupported filters rather than silently pretending to filter.
- Existing resume/job matching code was previously identified in the audit as reusable (`analyzeJobMatch`); Day 1 must re-confirm its current signature, authentication boundary, and callers before defining the adapter contract.

### 2.2 Interview Trainer

- `InterviewSettingsCard.tsx` defines question-count choices `3 | 5 | 8`.
- `InterviewRoom.tsx` contains `MAX_QUESTIONS_PER_SESSION = 5`, so the selected count is not consistently honoured. Sprint 12 should preserve the existing 3/5/8 UI options unless the owner explicitly approves a UI change.
- `frontend/lib/interviewTrainerSessionService.ts` already wraps authenticated session operations for `/api/interview/session` using a Firebase ID token.
- `frontend/app/api/interview/session/route.ts` already authenticates requests and stores sessions under `users/{uid}/interviewTrainerSessions/{sessionId}` through Firebase Admin/Firestore. GET, POST and PATCH lifecycle behavior exists. This is an important existing asset: extend its schema and lifecycle; do not create a second session store or duplicate the route.
- The inspected POST session shape does not visibly persist a requested `question_count`/`planned_question_count`. Additive schema work is still needed.
- PATCH turn handling reads and updates session state and deduplicates by `question_id`; the inspected implementation is a read/modify/write flow and needs a concurrency/idempotency review before relying on it for authoritative answer submission.
- `InterviewRoom.tsx` sends a session payload and signals to `/api/agent/chat`, then attempts to persist a turn through the session service. Persistence errors are caught/logged and do not clearly block the UI from progressing. This creates a risk of the UI showing progress that was not durably saved.
- The same room contains a hard-coded five-question ceiling, frontend fallback/template question creation when no questions exist, and hardcoded final-report values including 145 WPM, 4 fillers, 0.95 face-detected ratio and zero out-of-frame events. These must be removed or represented as unavailable unless actually measured.
- The room uses the existing shared `/api/agent/chat` route. That route proxies authenticated requests to the FastAPI agent service and is also used by the AI Career Agent. Sprint 12 must preserve its existing AI Career Agent behavior; do not repurpose or break the shared route.
- Existing session types include `hr | behavioral | technical | mixed | role_specific`; the five visible modes need a canonical mapping while preserving compatibility for legacy sessions.

## 3. Architecture corrections required

1. **Session persistence is not missing.** Replace any wording that says the trainer has no persistence or that all session state is only browser-held. The accurate issue is that a Firestore-backed authenticated session API exists, but the room's evaluation/progression path still has client-supplied state and weak persistence-failure handling.
2. **Extend existing API and Firestore collection.** Keep `users/{uid}/interviewTrainerSessions/{sessionId}` and existing auth helpers. Add only the minimum fields/endpoints needed for server-authoritative planning, evaluation and progression. Avoid a parallel store.
3. **Make persistence success a progression gate.** The UI must not advance to the next question until the answer/evaluation/next-state write is confirmed. Preserve the answer locally as a retryable draft if evaluation or persistence fails; do not lose typed or transcribed content.
4. **Use the server-known active question.** The client may submit `sessionId`, `questionId`, answer and request ID, but not authoritative question lists, evaluation, counters, status or report values. Server validates ownership and active question against Firestore.
5. **Question count remains 3/5/8.** Persist the selected count at creation and enforce it server-side. Follow-ups are tracked separately and must not consume the planned base-question count.
6. **Report only measured evidence.** Missing voice/camera signals are `unavailable`/`not_measured`; never substitute constants or infer measurements from enabled camera/mic settings.
7. **Preserve shared Agent route.** If dedicated trainer endpoints are added, they must be additive and must not change the contract used by AI Career Agent.

## 4. Provider decision gate correction

Adzuna is **not approved as primary yet**. Its India coverage, current quota, commercial/student-project terms, caching/storage permissions, attribution requirements and response-field behavior must be verified from current official documentation and a real authenticated API call. The original research document explicitly says no real API call was made. Therefore, no provider is yet marked `VERIFIED-TEST`.

**Single decision deadline:** Day 3. By then, record one of: (a) Adzuna passes the agreed India benchmark and terms review; (b) Adzuna fails and an owner-approved JSearch contingency is verified against current official docs/terms and a real API call; or (c) provider integration is BLOCKED. Do not defer the provider decision to Day 7 while building against an unverified assumption. Do not implement both providers by default.

Do not enable caching or persist provider descriptions/snippets until the applicable provider terms explicitly permit the intended retention and use. If terms are unclear, use a no-persistent-cache/no-provider-snippet-snapshot interim design or mark the workstream blocked pending owner/legal decision.

## 5. Revised 14-day execution emphasis (allocation remains 7 + 7)

| Day | Required emphasis / exit gate |
|---|---|
| 1 | Re-run source audit; verify route inventory, matching function contract, Firestore schema, provider official docs/terms and credentials. Record evidence and unresolved items. |
| 2 | Build only the provider adapter/config shape selected by Day 1; secrets server-only; redact query-string credentials from logs. |
| 3 | Real provider call and Pune/India benchmark. Decide PASS / SWITCH (owner-approved) / BLOCKED. No fake results. |
| 4 | Normalisation, capability-aware filters and caching only if terms permit; quota and stale-data behavior. |
| 5 | Reuse existing matcher after confirming signature; nullable/low-confidence results for insufficient snippets. |
| 6 | Replace localStorage persistence with authenticated server-side user-owned records; safe migration/export; explicit application-status confirmation. |
| 7 | End-to-end Job Search QA and owner review gate. If provider or terms are blocked, report blocked rather than claim completion. |
| 8 | Re-audit Interview Trainer source and tests; document exact baseline, route contracts and voice dependencies. |
| 9 | Extend existing Firestore session route/schema; persist 3/5/8 count; enforce active question, idempotency and safe retry; do not duplicate persistence. |
| 10 | Add mode-specific Technical and HR/Behavioral planning/evaluation behind additive contracts. |
| 11 | Aptitude: deterministic question generation and independent answer-key tests; defer categories that cannot be validated. |
| 12 | Company-specific and Custom modes; distinguish user-provided facts from generated practice material. |
| 13 | Personalization, follow-ups, and evidence-based report; measured signals only; persistence failure blocks progression. |
| 14 | Full regression/manual QA; verify legacy session reads and AI Career Agent route unchanged; record untested voice/provider paths as BLOCKED. |

## 6. Approval blockers before implementation

- Provider credentials and current provider terms/retention permissions.
- Owner decision on whether to use Adzuna or approve JSearch contingency after evidence.
- Confirm Firebase project and Firestore rules deployment access.
- Confirm 3/5/8 question count remains the desired UI behavior (recommended default: preserve).
- Confirm whether the sprint must include live voice QA; if no speech provider key exists, voice QA must remain explicitly BLOCKED.

## 7. Status vocabulary

This addendum is a planning correction only. It does not mean code is implemented, tests passed, manual QA passed or deployment verified. Keep the five acceptance status columns separate.

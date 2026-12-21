# Sprint 12 — Day 09 — Canonical Session Configuration and Server-Authoritative Lifecycle

> **WORKSTREAM B — Interview Trainer Engine Enhancement** · Status: **COMPLETED (Automated Verification Passed; Live Browser/Voice QA Pending Day 14).** See `evidence/day-09-lifecycle-report.md` for test and build results. Note: `agent-service/tests/test_interview_tools.py:24-33` was deliberately updated from max cap `10` to `15` to match `MAX_QUESTIONS_PER_SESSION = 15` (`NEW-1`).

## 1. Day Title and Objective
**Day 09 — Canonical Session Configuration.** Extend the existing session schema, unify the two entry points on one create-session path, persist the authoritative configuration (mode, planned question count, context), separate base questions from follow-ups, introduce the server-authoritative answer/complete endpoints and state machine, and make resumption preserve configuration. Planning at this stage uses the backend question tool for **one** minimal path so the lifecycle can be tested end to end; full mode strategies follow on Days 10–12.

## 2. Why This Day Is Necessary
All three of the highest-severity defects (wrong question evaluated, disconnected adaptive state, client-held session) and the question-count bug are *lifecycle* defects. Building mode strategies on top of them would reproduce the defects in every mode.

## 3. Confirmed Existing Implementation
✔ `schemas/trainer_session.py` (`InterviewTrainerSession`, statuses setup/in_progress/paused/completed/abandoned, existing ceilings). ✔ `crew/interview_manager.py` lifecycle functions. ✔ `app/api/interview/session/route.ts` + `lib/interviewTrainerSessionService.ts` (Admin persistence, ownership by path). ✔ Internal-JWT proxy pattern in `app/api/agent/chat/route.ts`, `lib/verifyInternalJwt.ts`, `agent-service/auth.py`. ✔ Two divergent creation flows (landing, setup). ✔ `InterviewRoom.tsx` with local progression.

## 4. Required Changes
(1) Pydantic + TS schema extension (doc 04 §3, doc 05 B1/B2/B7). (2) `POST /api/interview/session` validates config, builds `candidate_context`, calls Python `/interview/plan`, persists, returns first question. (3) New `POST /api/interview/session/{id}/answer` and `/complete`, `GET /api/interview/session/{id}`, `DELETE`. (4) Python endpoints `/interview/plan` (minimal), `/interview/evaluate` (wraps existing evaluator) with the corrected active-question handling. (5) State machine + idempotency + phase lock. (6) Room: read `planned_question_count`/progress from session; remove `MAX_QUESTIONS_PER_SESSION=5`; apply server `next`; keep voice/typing UI as is. (7) One shared `createInterviewSession` client helper; delete the duplicated template code from both pages. (8) Migration-on-read for v1 sessions.

## 5. Repository Files Likely To Be Affected
Modify ✔: `agent-service/schemas/trainer_session.py`, `agent-service/crew/interview_manager.py` (fix `questions_asked[-1]` usage by passing the active question explicitly), `agent-service/main.py` (new routes), ✔ `frontend/app/api/interview/session/route.ts`, ✔ `frontend/lib/interviewTrainerSessionService.ts`, ✔ `frontend/types/agent.ts` (trainer types), ✔ `frontend/app/dashboard/interview-trainer/page.tsx`, ✔ `…/setup/page.tsx`, ✔ `frontend/components/interview-trainer/InterviewRoom.tsx`. New *(proposed)*: `agent-service/schemas/interview_contracts.py`, `agent-service/crew/interview_state.py` (pure state-machine), `frontend/app/api/interview/session/[sessionId]/route.ts`, `…/answer/route.ts`, `…/complete/route.ts`, `frontend/lib/interviewSessionClient.ts`, `frontend/lib/interviewContext.ts` (candidate_context builder), tests: `agent-service/tests/test_interview_state_machine.py`, `test_interview_contracts.py`, `frontend/tests/interviewSessionApi.test.ts`, `interviewAnswerEndpoint.test.ts`, `interviewConfigValidation.test.ts`.

## 6. Dependencies and Prerequisite Decisions
Day 8 inventory. **Decision OQ-02** (question-count options 3/5/8 vs 5/10/15) — default: keep UI options, accept ≤15 server-side. Internal JWT secret already used by `/api/agent/chat` (reuse; no new secret).

## 7. Detailed Implementation Sequence
1. Write failing tests first for: count honoured (IT-02/03), wrong-question (IT-19), idempotency (IT-22), state transitions (IT-24), ownership (IT-29). 2. Extend schemas (`interview_mode`, `planned_question_count`, `time_per_question_seconds`, `focus_topics`, `company_name`, `job_description`, `candidate_context`, `question_plan`, counters, `phase`, `last_request_id`, `schema_version`); keep old fields; add `legacy_interview_type(mode)`. 3. `interview_state.py`: pure transition table (doc 04 §9) + guards. 4. `interviewContext.ts`: deterministic builder (skills, projects, experience, education; drop contact data; ≤3,000 chars) with `content_hash`. 5. `/interview/plan` (minimal): call existing `analyze_role` (now invoked) and `prepare_interview_questions` with `count = planned_question_count`, mapping `interview_mode` → current tool types; Pydantic-validate; mark questions `provenance:"generated_practice"`; failure → `PLANNING_FAILED`. (Mode-specific planners replace this on Days 10–12.) 6. Session create route: zod validate; mode-conditional rules; build context; internal-JWT call to Python; persist atomically; return sanitised session + first question (never the future questions). 7. Answer endpoint: load by path; check `status`/`phase`/`active_question_id`; idempotency via `clientRequestId`; **transaction**: persist raw answer + set `phase=evaluating`; call Python `/interview/evaluate` for the **active** question; transaction: persist evaluation, update counters, choose `next` (this day: `question` or `complete`; follow-ups enabled Day 13); return per training style. 8. Complete endpoint: idempotent; placeholder report builder returning `unavailable` until Day 13 (**no hardcoded report**). 9. Room: poll nothing; on each answer call the new endpoint; render server `next`; show "Q i / N" from session; delete the 5-question constant and the `artifact_generated` parser path for trainer answers. 10. Both pages call `createInterviewSession`; remove template questions and the fabricated `role_intelligence`. 11. v1 migration-on-read + legacy label. 12. Update the tests identified on Day 8 deliberately (list them in the day note).

## 8. API, Schema or Interface Changes
Create/answer/complete/get/delete per doc 05 §B1–B3, B6, B7. Python `/interview/plan`, `/interview/evaluate` per §B5 (internal JWT). `ChatRequest` and the 9 stream event types are **unchanged**; Route 4t left intact.

## 9. Security Considerations
`verifyAuth` → uid; session path from uid only; 404 on foreign ids; zod `.strict()` + Pydantic `extra="forbid"`; answer ≤8,000 chars; `private/answerKeys` sub-doc created now (empty until Day 11) and never returned; internal JWT minted per call (existing 60 s pattern); resume used only to build `candidate_context` at creation and not stored; no answer/resume/JD text in logs; rate limit via `trainerCalls` counter (limit default 120/day).

## 10. Failure Handling
Planner error → no session left `in_progress` (create fails cleanly, `PLANNING_FAILED`). Evaluator error → answer already persisted, `phase=failed_recoverable`, retry endpoint re-evaluates. Concurrent submits → second gets stored result/409. Resume after refresh → rehydrate from Firestore. Invalid transition → 409 with current phase. Python unreachable → 502 `EVALUATION_FAILED`, state unchanged.

## 11. Testing Strategy
IT-01…IT-06 (config, count, mode persistence, backend-owned questions), IT-19, IT-22…IT-24, IT-29, IT-30. Python: state-machine table (all legal/illegal transitions), schema `extra="forbid"` negatives, `legacy_interview_type` mapping, evaluator receives the active question (not `[-1]`). TS: endpoint tests with injected store and mocked Python client; a test asserting no question-text template literals remain in `frontend/app/dashboard/interview-trainer/**`. Regression: existing trainer/session suites updated only where Day 8 flagged defect-encoding tests.

## 12. Manual QA Checklist
☑ Canonical session config & planned count (3/5/8/10/15) validated & persisted in automated tests (live browser walkthrough pending Day 14) ☑ Server active-question evaluation & concurrent idempotency verified via API engine tests ☑ v1 legacy migration-on-read verified ☑ Ownership 404 isolation & private sub-doc deletion verified.

## 13. Acceptance Criteria
AC-B6: selected question count is honoured and persisted (3, 5, 8 and API 10, 15). AC-B7: one authoritative config; both entry points create identical sessions. AC-B8: base vs follow-up counters tracked separately. AC-B9: server evaluates the active question only. AC-B10: duplicate/concurrent submission safe. AC-B11: v1 sessions readable. AC-B12: no client-held session is trusted. AC-B13: report is never hardcoded (placeholder returns `unavailable`).

## 14. Definition of Done
Schema, endpoints, state machine, unified creation path and tests merged; frontend question templates and the Room's 5-limit removed; defect-encoding tests updated with notes; existing suites green.

## 15. Explicit Out-of-Scope Items
Mode-specific strategies (Days 10–12), follow-up generation (Day 13), real report (Day 13), UI redesign, new voice features.

## 16. Rollback Considerations
Keep Route 4t and the old creation helper behind `INTERVIEW_ENGINE_V2=false` for one release so the Room can fall back; v2 fields are additive in Firestore (old readers ignore them); delete v2 sessions' `private` docs if rolled back.

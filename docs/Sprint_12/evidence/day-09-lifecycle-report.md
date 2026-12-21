# Sprint 12 — Day 09 Evidence & Verification Report

**Date:** 2026-12-15  
**Scope:** Canonical Session Configuration, Server-Authoritative Lifecycle, Active-Question Fix, Unified Entry Creation (`AC-B6`–`AC-B13`).

---

## 1. Summary of Changes

### Python `agent-service/`
- **`schemas/trainer_session.py`**: Added additive v2 schema fields (`interview_mode`, `planned_question_count` `1..15`, `time_per_question_seconds`, `focus_topics`, `company_name`, `job_description`, `candidate_context`, `question_plan`, `plan_notes`, `active_question_id`, `base_completed`, `follow_ups_used`, `phase`, `last_request_id`, `schema_version`), `PlannedQuestion`, `CandidateContext`, `legacy_interview_type(mode)`, and `TrainerAnswerRecord` idempotency/timing fields while keeping `extra="forbid"`.
- **`schemas/interview_contracts.py`** *(new)*: Strict `extra="forbid"` Pydantic models for `/interview/plan` (`InterviewPlanRequest`, `InterviewPlanResponse`) and `/interview/evaluate` (`InterviewEvaluateRequest`, `EvaluationDimension`, `AnswerEvaluation`).
- **`crew/interview_state.py`** *(new)*: Deterministic state transition table (`TRANSITION_TABLE`), guard checks (`can_transition`, `transition_phase`), `is_duplicate_request`, and `migrate_v1_session` read-time migration.
- **`crew/interview_manager.py`**: Fixed **Defect G** across both trainer and legacy flows by replacing blind `questions_asked[-1]` indexing with `_get_active_question(session)`.
- **`tools/interview_tools.py`**: Raised `prepare_interview_questions` ceiling from `10` to `15` (`NEW-1` delta resolution, aligned with `MAX_QUESTIONS_PER_SESSION = 15`); updated `tests/test_interview_tools.py` accordingly.
- **`routes/interview.py` & `main.py`**: Added internal-JWT protected `POST /interview/plan` (invoking `analyze_role` + `prepare_interview_questions`, validating output, returning `502 PLANNING_FAILED` on invalid/empty plans) and `POST /interview/evaluate` (evaluating the single active question only). Preserved `/chat` Route 4t intact.

### Next.js `frontend/`
- **`types/agent.ts`**: Mirrored v2 `InterviewTrainerSession`, `PlannedQuestion`, `CandidateContext`, `AnswerEvaluation`, `SessionPhase`, and `InterviewMode`.
- **`lib/interviewContext.ts`** *(new)*: Deterministic, PII-stripped `buildCandidateContext(resume?)` capped at `<= 3000` chars with SHA-256 `content_hash`.
- **`lib/agentUsageService.ts`**: Added separate `checkAndIncrementTrainerUsage(uid)` incrementing `trainerCalls` (`TRAINER_DAILY_CALL_LIMIT`, default `120`) without consuming Career Agent's 50/day allowance.
- **`lib/interviewServerEngine.ts`** *(new)*: Strict Zod `.strict()` schemas, atomic Firestore batch/transaction store (`users/{uid}/interviewTrainerSessions/{sessionId}` + `/private/answerKeys`), 25s internal-JWT Python client, v1 migration-on-read, `sanitizeSessionForClient` (strips future unasked `question_plan` items), realistic-mock evaluation stripping, `clientRequestId` idempotency, active-question lock, recoverable `failed_recoverable` handling, and honest Day 9 `unavailable` completion placeholder.
- **API Routes**:
  - Updated `app/api/interview/session/route.ts` (`POST` -> `executeCreateSession`, `GET`/`DELETE` -> `executeGetSession`/`executeListSessions`/`executeDeleteSession`)
  - Created `app/api/interview/session/[sessionId]/route.ts` (`GET`, `PATCH`, `DELETE` removing session + `private/answerKeys`)
  - Created `app/api/interview/session/[sessionId]/answer/route.ts` (`POST`)
  - Created `app/api/interview/session/[sessionId]/complete/route.ts` (`POST`)
- **Unified Client & Room UI**:
  - Created `lib/interviewSessionClient.ts` & re-exported canonical helpers from `lib/interviewTrainerSessionService.ts`.
  - Updated `app/dashboard/interview-trainer/page.tsx` and `app/dashboard/interview-trainer/setup/page.tsx` to call the single `createInterviewSession` flow and removed all hardcoded client question templates and fake `role_intelligence` previews.
  - Updated `components/interview-trainer/InterviewRoom.tsx` to use server-driven progression (`/answer`, `/complete`, `PATCH` status), removed `MAX_QUESTIONS_PER_SESSION = 5`, removed `/api/agent/chat` `artifact_generated` path, removed client mount templates and literal report values, and preserved candidate draft answers with Retry on transient failure.

---

## 2. Automated Verification Results (Observed After Final Edit)

| Check | Command | Outcome | Details |
|---|---|---|---|
| **Backend `pytest`** | `cd agent-service; .\.venv\Scripts\pytest.exe -v` *(unsandboxed)* | **PASS** | **`155 passed, 0 failed`** (`33.89s`), including `test_interview_state_machine.py` & `test_interview_contracts.py` (`IT-19`, `IT-24`, `extra="forbid"`, `/interview/plan`, `/interview/evaluate`). |
| **Frontend Day 9 + Regression Suites** | `cd frontend; & $tsx` on 19 suites | **PASS (19/19)** | `interviewConfigValidation.test.ts` (6), `interviewSessionApi.test.ts` (4), `interviewAnswerEndpoint.test.ts` (5), `interviewTrainerSessionSecurity.test.ts` (19), `sessionLifecycleBugfix.test.ts` (5), `interviewRoomStateOwnership.test.ts` (10), `sprint10Regression.test.ts` (10), `trainerArtifacts.test.ts` (15), `computeSpeechSignals.test.ts` (25), `computeVisualSignals.test.ts` (15), `interviewSttRoute.test.ts` (15), `interviewTtsRoute.test.ts` (15), `useInterviewAudioPlayer.test.ts` (16), `useInterviewCamera.test.ts` (9), `useInterviewMicrophone.test.ts` (19), `internalAuth.test.ts` (6), `agentStreamClient.test.ts` (3/3), `agentSafety.test.ts` (Parts A–D), `agentToolContracts.test.ts` (all passed). Zero failures. |
| **Workstream A Job Regression** | `jobProviderAdapters.test.ts`, `jobOrchestrator.test.ts`, `jobQuotaReliability.test.ts` | **PASS** | All assertions passed (0 failures). |
| **ESLint (Day 9 files)** | `eslint` on all 11 Day 9 modified/created TS/TSX files | **PASS** | **0 errors** (3 pre-existing `react-hooks/exhaustive-deps` warnings on mount effects). |
| **TypeScript Type Check** | `cd frontend; .\node_modules\.bin\tsc.cmd --noEmit` | **PASS** | Exit `0` (0 errors). |
| **Production Build** | `cd frontend; .\node_modules\.bin\next.cmd build --webpack` | **PASS** | Compiled `21.3s`, `35/35` routes built (including new `[sessionId]`, `answer`, and `complete` routes), exit `0`. |

---

## 3. Acceptance Criteria Status (Day 09)
- **AC-B6 (Honour 3/5/8 & API 10/15):** **PASS** (automated) — verified in `test_interview_contracts.py` & `interviewSessionApi.test.ts`.
- **AC-B7 (One authoritative config & entry unification):** **PASS** (automated) — Landing & Setup share `createInterviewSession`; `IT-06` confirms zero template literals remain.
- **AC-B8 (Base vs follow-up counters):** **PASS** (automated) — `base_completed` & `follow_ups_used` tracked separately in Python/TS schemas and `/answer` transactions.
- **AC-B9 (Server evaluates active question only):** **PASS** (automated) — verified via `IT-19` in both Python `interview_manager` and Next.js `/answer` (`409 WRONG_QUESTION` guard).
- **AC-B10 (Duplicate/concurrent safe):** **PASS** (automated) — `clientRequestId` idempotency + `evaluating` phase lock verified in `IT-22` & `IT-24`.
- **AC-B11 (v1 sessions readable):** **PASS** (automated) — verified in Python `migrate_v1_session` & TS `migrateV1SessionOnRead`.
- **AC-B12 (Client session untrusted; ownership structural):** **PASS** (automated) — 404 isolation & `private/answerKeys` cleanup verified in `IT-29`.
- **AC-B13 (Never hardcoded report):** **PASS** (automated) — `/complete` omits unmeasured metrics and returns `report_status: "unavailable"` until Day 13.
- **Manual Browser/Voice Walkthrough:** Pending live QA (scheduled at Day 14 per project plan).

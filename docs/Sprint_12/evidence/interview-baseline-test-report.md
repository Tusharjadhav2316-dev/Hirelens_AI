# Interview Trainer Baseline Test Report (Sprint 12 — Day 08)

**Date:** 2026-12-15  
**Audited Commit:** `dc3acc8` (*main*)  
**Audit Boundary:** Zero application source code modifications (`AC-B5`).

---

## 1. Executive Summary

| Check | Command | Scope | Result | Status |
|---|---|---|---|---|
| **Python `agent-service` pytest** | `cd agent-service; .\.venv\Scripts\pytest.exe -v` *(unsandboxed due to CrewAI `secret.key` OS path)* | Full backend suite (145 tests, including 18 interview/trainer/signals/role test files) | `145 passed, 26 warnings in 79.90s` | **PASS** |
| **Frontend Interview TS Tests** | `cd frontend; & $tsx "tests\<file>"` | All 17 interview / auth / speech / visual / trainer TS suites | `14 PASS` (183 assertions passed, 0 failed), `3 FAIL` (`interviewFeedbackCard.test.ts`, `interviewQuestionCard.test.ts`, `interviewSetup.test.ts`) | **PARTIAL FAIL** *(3 pre-existing React hook test harness failures)* |
| **Frontend TypeScript Check** | `cd frontend; .\node_modules\.bin\tsc.cmd --noEmit` | Full TypeScript project check | Exit `0` (0 errors) | **PASS** |
| **Frontend Production Build** | `cd frontend; .\node_modules\.bin\next.cmd build --webpack` | All 35 static/dynamic routes (note: Turbopack hits Windows/OneDrive NTFS junction `os error 80`) | Compiled `19.0s`, `35/35` routes generated, Exit `0` | **PASS** |
| **Non-Mutating Defect G & H Repro** | Python CLI reproduction in `agent-service` | Pre-populated 5-question session at `question_index=0` + `ChatRequest` signal check | Confirmed `EVALUATED_Q=Q5` (`ANSWER_RECORDED_QID=5`) and `HAS_SPEECH=False HAS_VISUAL=False` | **CONFIRMED DEFECTS** |

> **Sandbox Environment Note:** Running `pytest` inside the Windows sandbox fails during collection on CrewAI-importing test modules with `PermissionError: [Errno 13]` on `C:\Users\vishal\AppData\Local\crewai\credentials\secret.key`. Executing the exact same `pytest -v` command outside sandbox runs cleanly and passes 145/145 tests.

---

## 2. Backend `agent-service` Baseline (`pytest -v`)

Executed: `cd agent-service; .\.venv\Scripts\pytest.exe -v`  
Summary: **`145 passed, 26 warnings in 79.90s`** (`0 failed`, `0 skipped`).

Interview / Trainer test files included in this run:
- `tests/test_interview_context_wiring.py`: 6 passed
- `tests/test_interview_feedback_schema.py`: 2 passed
- `tests/test_interview_prompt_injection.py`: 5 passed
- `tests/test_interview_question_personalization.py`: 5 passed
- `tests/test_interview_report_no_score.py`: 5 passed
- `tests/test_interview_session.py`: 5 passed
- `tests/test_interview_session_bounds_adversarial.py`: 5 passed
- `tests/test_interview_session_schema.py`: 5 passed
- `tests/test_interview_streaming_sequence.py`: 3 passed
- `tests/test_interview_tools.py`: 4 passed
- `tests/test_trainer_engine.py`: 8 passed *(masks Defect G via 1-item fixture & Defect H by bypassing `ChatRequest`)*
- `tests/test_trainer_report_no_score.py`: 2 passed
- `tests/test_trainer_session.py`: 7 passed
- `tests/test_role_intelligence.py`: 12 passed
- `tests/test_speech_signals_schema.py`: 4 passed
- `tests/test_visual_signals_schema.py`: 3 passed
- `tests/test_sprint9_full_regression.py` & `tests/test_sprint10_full_regression.py`: all 11 passed

---

## 3. Frontend Interview Test Baseline (`tsx`)

Executed inside `frontend/`:

| Test File | Result | Assertions / Notes |
|---|---|---|
| `tests/internalAuth.test.ts` | **PASS** (Exit 0) | 6 passed, 0 failed |
| `tests/interviewReportCard.test.ts` | **PASS** (Exit 0) | 4/4 passed |
| `tests/interviewRoomStateOwnership.test.ts` | **PASS** (Exit 0) | 10 passed, 0 failed |
| `tests/interviewSttRoute.test.ts` | **PASS** (Exit 0) | 15 passed, 0 failed |
| `tests/interviewTrainerSessionSecurity.test.ts` | **PASS** (Exit 0) | 19 passed, 0 failed |
| `tests/interviewTtsRoute.test.ts` | **PASS** (Exit 0) | 15 passed, 0 failed |
| `tests/computeSpeechSignals.test.ts` | **PASS** (Exit 0) | 25 passed, 0 failed |
| `tests/computeVisualSignals.test.ts` | **PASS** (Exit 0) | 15 passed, 0 failed |
| `tests/sessionLifecycleBugfix.test.ts` | **PASS** (Exit 0) | 5 passed, 0 failed |
| `tests/sprint10Regression.test.ts` | **PASS** (Exit 0) | 10 passed, 0 failed |
| `tests/trainerArtifacts.test.ts` | **PASS** (Exit 0) | 15 passed, 0 failed |
| `tests/useInterviewAudioPlayer.test.ts` | **PASS** (Exit 0) | 16 passed, 0 failed |
| `tests/useInterviewCamera.test.ts` | **PASS** (Exit 0) | 9 passed, 0 failed |
| `tests/useInterviewMicrophone.test.ts` | **PASS** (Exit 0) | 19 passed, 0 failed |
| `tests/interviewFeedbackCard.test.ts` | **FAIL** (Exit 1) | `TypeError: Cannot read properties of null (reading 'useState')` at `InterviewFeedbackCard.tsx:16` (direct function call outside React render) |
| `tests/interviewQuestionCard.test.ts` | **FAIL** (Exit 1) | `TypeError: Cannot read properties of null (reading 'useState')` at `InterviewQuestionCard.tsx:20` (direct function call outside React render) |
| `tests/interviewSetup.test.ts` | **FAIL** (Exit 1) | `TypeError: Cannot read properties of null (reading 'useState')` at `InterviewSetup.tsx:24` (direct function call outside React render) |

> **Root cause of the 3 frontend failures:** `interviewFeedbackCard.test.ts:28`, `interviewQuestionCard.test.ts:28`, and `interviewSetup.test.ts:11` invoke React function components directly (`Component(props)`) instead of rendering via React (`renderToStaticMarkup` / DOM renderer). Once `useState` hooks were added to those components prior to Sprint 12, direct invocation fails outside React's dispatcher context. Logged for stabilization alongside Workstream B tests.

---

## 4. Static Type Check & Production Build Baseline

- **`tsc --noEmit`** (`cd frontend; .\node_modules\.bin\tsc.cmd --noEmit`): Exit `0`, zero errors.
- **`next build --webpack`** (`cd frontend; .\node_modules\.bin\next.cmd build --webpack`): Compiled successfully in `19.0s`; `35/35` routes generated cleanly (exit `0`).

---

## 5. Non-Mutating Live Defect Reproductions

- **Defect G Reproduction:** Instantiated `InterviewTrainerSession` with `questions_asked=[Q1..Q5]`, `question_index=0`, invoked `interview_manager.process_trainer_answer(sess, "My answer to Q1")`:
  ```text
  DEFECT_G_QINDEX_WAS=0 EVALUATED_Q=Q5 ANSWER_RECORDED_QID=5
  ```
- **Defect H Reproduction:** Instantiated `ChatRequest` with `speech_signals` & `visual_signals`:
  ```text
  DEFECT_H_KEYS=attachments,interview_session,job_description,message,messages,resume,resume_text,trainer_session HAS_SPEECH=False HAS_VISUAL=False
  ```

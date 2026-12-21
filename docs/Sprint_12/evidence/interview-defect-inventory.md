# Interview Trainer Defect Inventory (Sprint 12 — Day 08 Audit)

**Date:** 2026-12-15  
**Audited Commit:** `dc3acc8` (*main*)  
**Audit Scope:** Read-only code inspection and non-mutating reproduction checks across `frontend/` and `agent-service/` (no application source code modified).  
**Key:** `CONFIRMED` = defect verified in current HEAD; `RESOLVED-BEFORE-SPRINT` = fixed prior to Day 8; `NEW` = additional defect discovered during Day 8 audit.

---

## Summary Matrix

| ID | Short Title | Status | Severity | Primary Files & Lines | Target Resolution Window |
|---|---|---|---|---|---|
| **Issue A** | Configured question count ignored; hardcoded cap of 5 | **CONFIRMED** | High | `InterviewSettingsCard.tsx:5`, `interview-trainer/page.tsx:132-163`, `setup/page.tsx:69-100`, `InterviewRoom.tsx:22,215`, `interview_manager.py:18`, `trainer_session.py:1-54` | Days 9–10 |
| **Issue B** | Final report uses hardcoded literals; `complete_trainer_session` never called | **CONFIRMED** | Critical | `InterviewRoom.tsx:227-296` (`avg_words_per_minute: 145`, `total_fillers: 4`, `face_detected_ratio: 0.95`), `interview_manager.py:878-899` | Days 9, 11 |
| **Issue C** | Interview-type vocabulary mismatch; `aptitude` & `custom` collapsed to `"mixed"` | **CONFIRMED** | High | `InterviewTypeGrid.tsx`, `interview-trainer/page.tsx:122-129`, `InterviewConfigForm.tsx:6`, `trainer_session.py`, `interview_tools.py:41` | Days 9–10, 12 |
| **Issue D** | Frontend generates 5 hardcoded template questions instead of AI/backend tool | **CONFIRMED** | Critical | `interview-trainer/page.tsx:132-163`, `setup/page.tsx:69-100`, `InterviewRoom.tsx:315-346` | Days 9–10 |
| **Issue E** | Incomplete personalization; resume/JD missing from Room; `analyze_role` unused | **CONFIRMED** | High | `InterviewRoom.tsx:136-141`, `setup/page.tsx:30,143,183-186`, `interview-trainer/page.tsx:170-184`, `interview_tools.py:437-525` | Days 9–10 |
| **Defect F** | SSE/NDJSON stream-protocol mismatch silently drops backend trainer artifacts | **CONFIRMED** | Critical | `InterviewRoom.tsx:166-168` (`event.event === "artifact_generated"`) vs `crew/manager.py:435` (`{"type":"artifact","artifact":...}`) & `agentStreamClient.ts:40-48` | Day 9 |
| **Defect G** | Engine always evaluates `questions_asked[-1]` instead of `question_index` | **CONFIRMED** | Critical | `crew/interview_manager.py:248,516,543,675,707` | Day 9 |
| **Defect H** | Client `speech_signals` and `visual_signals` silently dropped by `ChatRequest` & Route 4t | **CONFIRMED** | High | `InterviewRoom.tsx:139-140`, `schemas/events.py:63-72`, `main.py:39-103`, `crew/manager.py:403-408` | Days 9, 11 |
| **Defect I** | Disconnected adaptive state; backend `trainer_session` update not streamed | **CONFIRMED** | Critical | `crew/manager.py:433-447`, `InterviewRoom.tsx:185,213` | Days 9, 11 |
| **Defect J** | Stateless client-held session trusted by `/api/agent/chat` & Python engine | **CONFIRMED** | High | `InterviewRoom.tsx:138`, `main.py:79-82` | Days 9–10 |
| **Defect K** | `_evaluate_trainer_answer` ignores `interview_type`, `training_mode`, and `job_description` | **CONFIRMED** | High | `crew/interview_manager.py:459-470` (`evaluate_interview_answer._run(question, answer, resume_text)`) | Days 11–12 |
| **Defect L** | Two divergent UI setup flows with drifting capabilities and fields | **CONFIRMED** | Medium | `interview-trainer/page.tsx` vs `interview-trainer/setup/page.tsx` | Day 13 |
| **NEW-1** | `prepare_interview_questions` caps count at 10 while engine allows 15 | **NEW** | Medium | `agent-service/tools/interview_tools.py:50` (`min(10, count)`) vs `crew/interview_manager.py:18` (`MAX_QUESTIONS_PER_SESSION = 15`) | Days 9–10 |
| **NEW-2** | Dashboard cards read forbidden numeric `score`/`overall_score` and fabricate `77%` baseline | **NEW** | Medium | `YourProgressCard.tsx:12-32` (`averageScore` / `77`), `RecentSessionsList.tsx:22-36` | Day 13 |
| **NEW-3** | Agent Workspace mock interview flow drops `config.count` and uses legacy Sprint 9 state | **NEW** | Low | `frontend/app/dashboard/agent/page.tsx:70-74` (`handleStartInterview`) | Day 13 (scope isolation) |

---

## Detailed Defect Verification & Reproduction Evidence

### Issue A — Configured Question Count Ignored (`3 / 5 / 8` vs Fixed `5` vs Python `15`)
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `frontend/components/interview-trainer/InterviewSettingsCard.tsx:5`: `export type QuestionCountOption = 3 | 5 | 8;`
  - `frontend/app/dashboard/interview-trainer/page.tsx:132-163`: constructs a 5-element literal array `templateQuestions` and slices `.slice(0, questionCount)`. Selecting `8` still produces `5` questions.
  - `frontend/app/dashboard/interview-trainer/setup/page.tsx:69-100`: builds a fixed 5-element array with no question count configuration.
  - `frontend/components/interview-trainer/InterviewRoom.tsx:22,215`: `const MAX_QUESTIONS_PER_SESSION = 5;` and `const isFinished = nextIndex >= Math.min(totalQuestions, MAX_QUESTIONS_PER_SESSION);`. Selecting `8` stops at `5`.
  - `agent-service/schemas/trainer_session.py:1-54` & `frontend/types/agent.ts:204-222`: `InterviewTrainerSession` has neither `planned_question_count` nor `time_per_question_seconds`.
  - `agent-service/crew/interview_manager.py:18`: `MAX_QUESTIONS_PER_SESSION = 15` (mismatched with Room's `5`).
- **Reproduction:** Choose `8 Questions` in `InterviewSettingsCard` on `/dashboard/interview-trainer` and inspect the `POST /api/interview/session` body: `questions_asked.length === 5` instead of `8`, and `InterviewRoom.tsx` finishes at `nextIndex >= Math.min(totalQuestions, 5)`.

### Issue B — Hardcoded Report Metrics & Unused Report Engine
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `frontend/components/interview-trainer/InterviewRoom.tsx:227-296` (`handleCompleteInterview`): creates a static object in browser state with:
    - Line 256: `avg_words_per_minute: 145`
    - Line 257: `total_fillers: 4`
    - Line 265: `face_detected_ratio: 0.95`
    - Line 266: `out_of_frame_events: 0`
    - Static `readiness_by_category`, `strengths`, `improvement_areas`, `priority_topics`.
  - `agent-service/crew/interview_manager.py:878-899` (`complete_trainer_session`): never invoked by `InterviewRoom.tsx`, `crew/manager.py`, or any Next.js API route.
- **Reproduction:** Complete a session in `InterviewRoom.tsx` via `handleCompleteInterview` (whether camera/mic were active or disabled, and regardless of speaking pace) -> `saveSessionReport` persists literal `145` WPM, `4` fillers, `0.95` face ratio.

### Issue C — Interview Type Mismatch (`aptitude` & `custom` Lost)
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `frontend/components/interview-trainer/InterviewTypeGrid.tsx`: UI presents 5 IDs: `"technical"`, `"behavioral"`, `"aptitude"`, `"company_specific"`, `"custom"`.
  - `frontend/app/dashboard/interview-trainer/page.tsx:122-129`: maps `"aptitude"` -> `"mixed"` and `"custom"` -> `"mixed"`, `"company_specific"` -> `"role_specific"`.
  - `frontend/components/interview-trainer/InterviewConfigForm.tsx:6`: allows `"technical" | "behavioral" | "hr" | "mixed"`.
  - `frontend/types/agent.ts:207` & `agent-service/schemas/trainer_session.py`: `"hr" | "behavioral" | "technical" | "mixed" | "role_specific"`.
  - `agent-service/tools/interview_tools.py:41`: `prepare_interview_questions` restricts `interview_type` to `Literal["hr", "behavioral", "technical", "mixed"]`; zero aptitude question generation/evaluation exists.
- **Reproduction:** Select `Aptitude` on `/dashboard/interview-trainer` -> `handleStartInterview` transforms `interviewType` via `typeMap` (`aptitude -> mixed`), losing the user's mode before `createTrainerSession` is called.

### Issue D — Frontend-Generated Template Questions
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `frontend/app/dashboard/interview-trainer/page.tsx:132-163`: `handleStartInterview` builds 5 hardcoded template strings (`Question 1: Tell me about your background...`, etc.).
  - `frontend/app/dashboard/interview-trainer/setup/page.tsx:69-100`: `handleConfirmAndSave` builds 5 hardcoded template strings.
  - `frontend/components/interview-trainer/InterviewRoom.tsx:315-346`: mount fallback if `questions_asked` is empty also inserts 5 hardcoded template strings client-side.
  - `prepare_interview_questions` in `agent-service/tools/interview_tools.py` is never called during `/dashboard/interview-trainer` session setup.
- **Reproduction:** Search callers of `prepare_interview_questions` across `frontend/` -> `0` calls; inspect `page.tsx:132-163` and `setup/page.tsx:69-100` where questions are synthesized purely via client-side template literals.

### Issue E — Incomplete Personalization & Unused `analyze_role`
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `frontend/components/interview-trainer/InterviewRoom.tsx:136-141`: sends `{ messages, trainer_session, speech_signals, visual_signals }` to `/api/agent/chat` with **zero** `resume`, `resume_text`, or `job_description`.
  - `frontend/app/dashboard/interview-trainer/setup/page.tsx:30`: destructures `const { resume } = useResume();` and never uses `resume`; line 143 (`hasJd = jobDescription.trim().length > 20`) only computes a fake client preview label without saving `job_description` to Firestore.
  - `frontend/app/dashboard/interview-trainer/page.tsx:170-184`: constructs a fake `role_intelligence` object client-side (`evidence_basis: "role_inference"`).
  - `agent-service/tools/interview_tools.py:437-525`: `@tool("analyze_role")` exists and works cleanly, but codebase search across `agent-service/crew/` and `main.py` shows `0` runtime invocations.
- **Reproduction:** Fill a job description in `setup/page.tsx` and start an interview -> inspect `createTrainerSession` payload (lines 102–112): `job_description` and `resume` are absent; grep `analyze_role` in `agent-service/crew/` and `main.py` -> 0 results.

### Defect F — Stream-Protocol Mismatch Drops Backend Trainer Artifacts
- **Status:** `CONFIRMED` (Critical)
- **Verified Locations:**
  - `frontend/components/interview-trainer/InterviewRoom.tsx:166-168`:
    ```ts
    if (event.event === "artifact_generated" && event.data?.artifact) {
    ```
  - `agent-service/crew/manager.py:435`:
    ```python
    await bus.push({"type": "artifact", "artifact": a_item})
    ```
  - `agent-service/schemas/events.py:29-32` & `frontend/lib/agentStreamClient.ts:40-48`: canonical stream schema uses `event.type === "artifact"` with top-level `event.artifact`.
- **Reproduction:** Compare `InterviewRoom.tsx:166-168` against `manager.py:435` (`{"type": "artifact", ...}`). Because `event.event` is always `undefined` in canonical NDJSON events, `artifactData` inside `handleSubmitAnswer` always remains `null` and falls back to `"Recorded response."` (`InterviewRoom.tsx:175-184`).

### Defect G — Python Engine Evaluates `questions_asked[-1]` Instead of `question_index`
- **Status:** `CONFIRMED` (Critical)
- **Verified Locations:**
  - `agent-service/crew/interview_manager.py:707` (`process_trainer_answer`):
    `current_q = session.questions_asked[-1]`
  - Also at `interview_manager.py:516` (`_count_trainer_follow_ups`), `543` (`_decide_trainer_action`), `675` (`present_trainer_question`), and `248` (`process_answer`).
- **Live Non-Mutating Reproduction (Executed 2026-12-15 via `.venv\Scripts\python.exe`):**
  Constructed `InterviewTrainerSession` with 5 questions (`Q1`..`Q5`) and `question_index=0`, called `interview_manager.process_trainer_answer(sess, "My answer to Q1")`. Observed verbatim output:
  ```text
  DEFECT_G_QINDEX_WAS=0 EVALUATED_Q=Q5 ANSWER_RECORDED_QID=5
  ```
  Evaluating at `question_index=0` mistakenly evaluated `Q5` and recorded `question_id="5"`.

### Defect H — Speech & Visual Signals Silently Dropped by `ChatRequest` / Manager
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `frontend/components/interview-trainer/InterviewRoom.tsx:139-140`: sends `speech_signals` and `visual_signals` in JSON body to `/api/agent/chat`.
  - `agent-service/schemas/events.py:63-72`: `ChatRequest` defines only `messages`, `message`, `resume`, `resume_text`, `job_description`, `attachments`, `interview_session`, `trainer_session`. It does NOT declare `speech_signals` or `visual_signals` (Pydantic default ignores extra keys).
  - `agent-service/main.py:39-103` & `crew/manager.py:403-408`: `process_trainer_answer(...)` is called without `speech_signals` or `visual_signals`, so both default to `None`.
- **Live Non-Mutating Reproduction (Executed 2026-12-15 via `.venv\Scripts\python.exe`):**
  Validated `ChatRequest(messages=[...], trainer_session=..., speech_signals={"words_per_minute":140}, visual_signals={"camera_enabled":False})` and inspected `.model_dump().keys()`. Observed verbatim output:
  ```text
  DEFECT_H_KEYS=attachments,interview_session,job_description,message,messages,resume,resume_text,trainer_session HAS_SPEECH=False HAS_VISUAL=False
  ```

### Defect I — Disconnected Adaptive State Between Backend and Room
- **Status:** `CONFIRMED` (Critical)
- **Verified Locations:**
  - `agent-service/crew/manager.py:433-447`: pushes `artifact` and `message_delta` to `bus`, puts `"trainer_session": session.model_dump()` only in the Python function return dict (never in any streamed event).
  - `frontend/components/interview-trainer/InterviewRoom.tsx:185,213`: writes local `answerRecord` to Firestore via `patchSessionTurn` and advances linearly via `const nextIndex = session.question_index + 1;`, ignoring adaptive follow-ups, retry offers, or server difficulty stepping.

### Defect J — Client-Held Session Trusted Over Server State
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `frontend/components/interview-trainer/InterviewRoom.tsx:138`: sends client React `session` snapshot in POST body to `/api/agent/chat`.
  - `frontend/app/api/agent/chat/route.ts` forwards payload directly to `agent-service`.
  - `agent-service/main.py:79-82`: parses `trainer_session` from request body without loading or verifying Firestore authoritative state or turn integrity.

### Defect K — Evaluator Ignores Mode, Interview Type & JD Context
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - `agent-service/crew/interview_manager.py:459-470` (`_evaluate_trainer_answer`): signature accepts `interview_type`, `target_role`, `job_description`, `resume_text`, `training_mode`, `difficulty`, but body executes only:
    ```python
    raw_feedback = evaluate_interview_answer._run(
        question=question,
        answer=answer,
        resume_text=resume_text,
    )
    ```
  - `job_description`, `training_mode`, `interview_type`, and `difficulty` are never passed into `evaluate_interview_answer._run`.

### Defect L — Two Divergent Setup Flows
- **Status:** `CONFIRMED`
- **Verified Locations:**
  - Entry 1: `frontend/app/dashboard/interview-trainer/page.tsx` (`InterviewTypeGrid` 5 modes + `InterviewSettingsCard` `3|5|8` questions + `2|3|5` min timer + voice/camera toggles).
  - Entry 2: `frontend/app/dashboard/interview-trainer/setup/page.tsx` (`RoleInput` + `InterviewConfigForm` `technical|behavioral|hr|mixed` + `jobDescription` textarea + fake 400ms preview + `MediaConsentPanel`).

---

## Newly Discovered Issues During Day 08 Audit (`NEW`)

### NEW-1 — Question Generator Max Count Ceiling (`10`) Conflicts with Engine Ceiling (`15`)
- **Status:** `NEW` (Medium)
- **Verified Location:** `agent-service/tools/interview_tools.py:50` (`safe_count = max(1, min(10, count))`) vs `agent-service/crew/interview_manager.py:18` (`MAX_QUESTIONS_PER_SESSION = 15`) and `docs/Sprint_12/04_Interview_Trainer_Architecture.md` target maximum (up to `15`).
- **Impact:** If Day 9/10 allows 12 or 15 planned questions or batch-generates questions via `prepare_interview_questions`, counts >10 will silently truncate at 10 unless `prepare_interview_questions` allows up to 15 (or generates in batches) and `test_interview_tools.py:24-33` is updated accordingly.

### NEW-2 — Landing Progress & Recent Sessions Read Forbidden Numeric Score Fields
- **Status:** `NEW` (Medium)
- **Verified Locations:**
  - `frontend/components/interview-trainer/YourProgressCard.tsx:12-32`: checks `s.final_report?.overall_score || s.final_report?.score`; when absent (all valid qualitative reports), falls back to hardcoded **`averageScore = 77`** when `sessions.length > 0`, and derives 4 synthetic category percentages (`+4`, `-5`, `+2`, `+6`).
  - `frontend/components/interview-trainer/RecentSessionsList.tsx:22-36`: checks `session.final_report?.overall_score || session.final_report?.score` for score badges.
- **Impact:** Directly conflicts with the zero-score qualitative report contract (ADR-12-14) and displays a fabricated `77%` baseline score on the Interview Trainer landing page once any session exists.

### NEW-3 — Agent Workspace Legacy Mock Interview Drops `count`
- **Status:** `NEW` (Low)
- **Verified Location:** `frontend/app/dashboard/agent/page.tsx:70-74` (`handleStartInterview` omits `config.count` from the synthesized prompt to `/api/agent/chat`) and routes into legacy Sprint 9 `interview_session` rather than `/api/interview/session`.

# Day 11 Evidence Report — Aptitude & Logic Engine

**Status:** COMPLETED (`AC-B19` .. `AC-B24` verified; awaiting owner Day 11 review before Day 12)

## 1. Summary of Implemented Architecture

### Python Generation, Solvers, and Strategy (`agent-service`)
- **Schemas:**
  - Created `agent-service/schemas/aptitude.py` (`GeneratedAptitudeItem`, `ServerAnswerKeyRecord`, `AptitudeResult`, `AptitudeCategory`, `AptitudeFormat`, `AptitudeVerification`, `extra="forbid"`).
  - Extended `PlannedQuestion`, `QuestionAskedRecord`, and `TrainerAnswerRecord` in `agent-service/schemas/trainer_session.py` and `agent-service/schemas/interview_session.py` (`options`, `subtopic`, `tolerance`, `verification`, `aptitude_result`).
- **Deterministic Quantitative & Logical Generators + Independent Solvers (Zero LLM Calls):**
  - `agent-service/tools/aptitude_generators/quantitative.py`: Implements `QUANTITATIVE_SUBTOPICS` (`percentages`, `ratios`, `averages`, `time_and_work`, `speed_distance_time`, `interest`, `number_series`) with paired deterministic generators (`generate_quantitative`) and independent solver (`solve_quantitative`).
  - `agent-service/tools/aptitude_generators/logical.py`: Implements `LOGICAL_SUBTOPICS` (`pattern_series`, `syllogisms`, `ordering_puzzle`, `coding_decoding`) with finite set-logic Venn truth solver (`solve_syllogism`), brute-force permutation uniqueness solver (`solve_ordering_puzzle`), and independent verifier (`solve_logical`).
  - `agent-service/tools/aptitude_generators/__init__.py`: `verify_item_with_solver` and `generate_verified_item` enforce unique 4-option invariants and solver-answer equality before acceptance.
- **Verbal Two-Pass Blind Verification & Fallback:**
  - `agent-service/tools/aptitude_generators/verbal.py`: Implements `VERBAL_SUBTOPICS` (`vocabulary`, `grammar`, `reading_comprehension`) with two-pass blind LLM verification (`verification="model_asserted"`). Items failing agreement after 2 attempts return `None` cleanly.
- **`AptitudeStrategy` & Rollback Flag:**
  - Registered `"aptitude": AptitudeStrategy()` in `agent-service/crew/interview_strategies/__init__.py` and implemented in `agent-service/crew/interview_strategies/aptitude.py`.
  - Uses CSPRNG base seeds (`secrets.randbelow`), rotates categories (`quantitative`, `logical`, optional `verbal`), replaces failed verbal items with solver-verified deterministic items, records an explicit `plan_notes` disclosure that JD/company/resume are intentionally ignored, and enforces `INTERVIEW_MODE_APTITUDE_ENABLED` rollback flag.

### Next.js Server-Authoritative Storage, Grading & Reporting (`frontend`)
- **Server-Only Key Storage & Non-Leak Sanitization:**
  - Extended `InterviewSessionStore` with `getPrivateAnswerKeys(uid, sessionId)` reading `users/{uid}/interviewTrainerSessions/{sid}/private/answerKeys` in `frontend/lib/interviewServerEngine.ts`.
  - `sanitizeSessionForClient` strips `question_plan`, `last_answer_response`, and hides `aptitude_result` in `realistic_mock` sessions until `status === "completed"`.
- **Zero-LLM Deterministic Grading (`executeSubmitAnswer`):**
  - Added structured optional `selectedOption` and `numericValue` fields to `SubmitAnswerSchema` in `frontend/lib/interviewServerEngine.ts` and `frontend/lib/interviewSessionClient.ts`.
  - For `interview_mode === "aptitude"`, `executeSubmitAnswer` never calls `deps.python.evaluateAnswer`, grading deterministically against `private/answerKeys` (exact case/whitespace-normalized MCQ match; exact integer or `±0.01` decimal tolerance for numeric items; non-numeric input on numeric items unlocks `awaiting_answer` and returns `400 INVALID_ANSWER`).
  - Soft-timer status (`within_time = timeTakenMs <= time_per_question_seconds * 1000`) is recorded cleanly without rejecting late submissions.
- **Truthful Aptitude Completion Summary (`executeCompleteSession`):**
  - Aggregates persisted `answers_given[].aptitude_result` per category (`correct`, `total`, `accuracy_pct`, `avg_time_ms`) and full `item_review` (prompt, selected option, verified key, explanation, time, and verification provenance).

### Frontend Interactive Aptitude UI (`frontend/components`)
- Created `frontend/components/interview-trainer/AptitudeAnswerInput.tsx` with 4-option MCQ radio selection, decimal numeric input, soft countdown display, `"AI-assisted verification"` / `"Solver-verified item"` indicator, and double-submit prevention.
- Wired `TrainerQuestionCard.tsx` (keyed by `questionId` for clean per-item reset), `ArtifactRenderer.tsx`, `InterviewRoom.tsx`, `TrainerAnswerFeedback.tsx`, `TrainerInterviewReport.tsx`, and `InterviewTypeGrid.tsx` (`NEXT_PUBLIC_INTERVIEW_MODE_APTITUDE_ENABLED=false` toggle).

## 2. Verification Results

- **Python Backend Tests (`agent-service/.venv/Scripts/pytest.exe -v agent-service/tests/`):** `183 passed, 26 warnings` (`exit code 0`), including:
  - `test_aptitude_generators.py`: 200 seeds × every quantitative & logical subtopic (`IT-11`) — all deterministic, solver-verified, and unique-4-option compliant.
  - `test_aptitude_solvers.py`: Set-logic Venn syllogism solver, brute-force unique ordering solver, decimal tolerance, and tamper detection.
  - `test_aptitude_verbal_verification.py`: 2-pass agree (`model_asserted`), disagree retry, and deterministic fallback.
  - `test_aptitude_grading.py`: Strategy registration, JD/resume/company isolation note, answer key separation, and `INTERVIEW_MODE_APTITUDE_ENABLED=false` rollback block.
- **Frontend Tests (`tsx` after final code edit):** **45 passed, 0 failed**:
  - `tests/interviewSessionApi.test.ts`: 4 passed, 0 failed
  - `tests/interviewAnswerEndpoint.test.ts`: 6 passed, 0 failed
  - `tests/aptitudeGradingAndUi.test.ts`: 5 passed, 0 failed (`IT-12`, `IT-13`, `IT-14`, `AC-B21`, `AC-B23`, React SSR markup render)
  - `tests/interviewConfigValidation.test.ts`: 6 passed, 0 failed
  - `tests/interviewTrainerSessionSecurity.test.ts`: 19 passed, 0 failed
  - `tests/sessionLifecycleBugfix.test.ts`: 5 passed, 0 failed
- **ESLint (`frontend` modified Day 11 files, after final edit):** `0 errors` (`6` pre-existing warnings in `TrainerInterviewReport.tsx`, `TrainerQuestionCard.tsx`, `InterviewRoom.tsx`).
- **Production Build (`.\node_modules\.bin\next.cmd build --webpack`, after final edit):** Compiled cleanly (`35/35` static/dynamic routes, `exit code 0`).
- **TypeScript (`.\node_modules\.bin\tsc.cmd --noEmit`, post-build):** Verified `0` errors.

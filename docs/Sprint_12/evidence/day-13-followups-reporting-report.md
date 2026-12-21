# Day 13 Evidence Report — Adaptive Follow-Ups, Style Differentiation, Signals & Measured Reporting

**Status:** COMPLETED (`AC-B30` .. `AC-B35` verified; awaiting owner Day 13 review before Day 14)

## 1. Summary of Implemented Architecture

### Schemas & Contracts
- **Measured Report Schema (`agent-service/schemas/trainer_report.py`):**
  - Created `TrainerReport`, `DimensionCountRow`, `EvidenceStatement`, `DeliveryReportSection`, `VisualReportSection`, and `QuestionReviewItem` with `extra="forbid"` and zero numeric readiness/hiring score fields (`IT-27`).
- **API & Session Contracts (`agent-service/schemas/interview_contracts.py`, `trainer_session.py`, `interview_session.py`, `frontend/types/agent.ts`):**
  - Added `InterviewFollowUpRequest`, `InterviewFollowUpResponse`, and `InterviewReportRequest`.
  - Extended `QuestionAskedRecord` with `kind` (`"base" | "follow_up"`) and `parent_id`, and `TrainerAnswerRecord` with bounded `attempts[]` for Coaching retries.

### Adaptive Follow-Up Engine (`agent-service/crew/interview_manager.py`, `routes/interview.py`, `frontend/lib/interviewServerEngine.ts`)
- Implemented `is_follow_up_eligible` enforcing: `follow_up_recommended` AND `follow_ups_for_base < 1` AND `follow_ups_used < floor(planned_question_count / 2)` AND `interview_mode != "aptitude"` AND `kind != "follow_up"` (no nested follow-ups) AND `time_remaining` AND `INTERVIEW_FOLLOWUPS_ENABLED != "false"`.
- Added authenticated `POST /interview/follow-up` (`generate_validated_follow_up`) receiving parent question, candidate answer, follow-up reason, `candidate_context`, `job_description`, and **all prior session questions** inside delimited blocks; validates non-duplication (`normalized_jaccard < 0.8`), grounding, and non-software role-agnostic constraints.
- Integrated fail-open Step 2b follow-up generation in `executeSubmitAnswer` outside the Firestore turn transaction; follow-up failures skip cleanly and advance to the next base question without blocking the session.

### Coaching vs Realistic Mock Behavior & Signal Validation (`frontend`)
- **Strict Zod Signal Validation:** Added `SpeechSignalsSchema` and `VisualSignalsSchema` (`.strict()`) onto `SubmitAnswerSchema` in [`interviewServerEngine.ts`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/lib/interviewServerEngine.ts).
- **Room Signal Gating (`InterviewRoom.tsx`):** Sends `speechSignals` strictly when `mic.recordingDuration > 0` and `visualSignals` strictly when `camera_enabled` is true; typed answers cleanly submit `null` for both.
- **Coaching Single Retry (`executeSubmitAnswer`, `InterviewRoom.tsx`):** Returns `retry_offered: true` once per base question in Coaching mode (never in Realistic Mock or Aptitude), stores both initial and retry submissions in `attempts[]`, caps `retry_count` at `1`, and leaves `base_completed` aligned strictly with unique base questions completed.

### Real Measured Report Builder (`agent-service/crew/interview_report.py`, `routes/interview.py`, `tools/interview_tools.py`, `complete/route.ts`, `TrainerInterviewReport.tsx`)
- Implemented `build_report(session, include_narrative=False)` and mounted authenticated `POST /interview/report`:
  - Sets `report_status` cleanly to `"complete"`, `"partial"` (on abandoned, paused, incomplete count, or missing evaluations listing exact missing IDs), or `"unavailable"` (`< 1` evaluated answer or when `INTERVIEW_REPORT_V2_ENABLED=false`).
  - Aggregates `dimension_counts`, qualitative `readiness_by_category`, evidence-linked `strengths`/`improvement_areas`, deterministic `next_practice_suggestions`, `question_review`, and `band_legend`.
  - Computes `delivery` (`avg_words_per_minute`, `total_fillers`, `total_long_pauses`, `answers_measured`) strictly from persisted `speech_signals` and `visual` strictly from persisted camera-enabled `visual_signals`—never zero-filling or synthesizing unmeasured metrics (`IT-26`, `IT-31`).
  - Implemented `validate_narrative_numbers` rejecting any optional summary containing numeric tokens absent from persisted report data.
- Updated [`tools/interview_tools.py`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/agent-service/tools/interview_tools.py) `_fallback_report` to remove hardcoded generic strings while preserving `InterviewReportArtifactData` validation cleanly.
- Updated [`complete/route.ts`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/app/api/interview/session/[sessionId]/complete/route.ts), [`executeCompleteSession`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/lib/interviewServerEngine.ts), [`InterviewRoom.tsx`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/components/interview-trainer/InterviewRoom.tsx) (`Generate Report` retry CTA on 502 `REPORT_FAILED`), and [`TrainerInterviewReport.tsx`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/components/agent/artifacts/TrainerInterviewReport.tsx).

## 2. Verification Results

- **Python Backend Tests (`agent-service/.venv/Scripts/pytest.exe -v agent-service/tests/`):** **204 passed, 26 warnings, 0 failed** (`exit code 0`), including:
  - [`test_follow_up_policy.py`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/agent-service/tests/test_follow_up_policy.py): Per-base cap (`1`), session cap (`floor(N/2)`), no nested follow-ups, aptitude exclusion, rollback flag, and duplicate rejection.
  - [`test_trainer_report_builder.py`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/agent-service/tests/test_trainer_report_builder.py): `complete`/`partial`/`unavailable` statuses, exact persisted `delivery`/`visual` means/sums, omitted unmeasured sections, zero score keys, narrative unseen-number rejection, and `INTERVIEW_REPORT_V2_ENABLED=false`.
  - [`test_training_style_behaviour.py`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/agent-service/tests/test_training_style_behaviour.py): All 5 canonical modes registered; zero fixed generic strings in `_fallback_report`.
- **Frontend Test Suites (`tsx`):** **55 passed, 0 failed**:
  - [`interviewReportRendering.test.ts`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/tests/interviewReportRendering.test.ts): `5 passed` (`IT-20`, `IT-32`, fail-open skip, `IT-21` retry/mock separation, `IT-31`/`IT-26` bounded signals, `REPORT_FAILED` recovery & partial `TrainerInterviewReport` UI check)
  - `interviewCompanyConfig.test.ts`: `5 passed`
  - `interviewSessionApi.test.ts`: `4 passed`
  - `interviewAnswerEndpoint.test.ts`: `6 passed`
  - `aptitudeGradingAndUi.test.ts`: `5 passed`
  - `interviewConfigValidation.test.ts`: `6 passed`
  - `interviewTrainerSessionSecurity.test.ts`: `19 passed`
  - `sessionLifecycleBugfix.test.ts`: `5 passed`
- **ESLint (`frontend` Day 13 runtime & test files):** `0 errors` (`3` pre-existing warnings).
- **Production Build (`.\node_modules\.bin\next.cmd build --webpack`):** Compiled cleanly (`35/35` routes, `exit code 0`).
- **TypeScript (`.\node_modules\.bin\tsc.cmd --noEmit`, post-build):** Verified `0` errors.

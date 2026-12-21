# Day 12 Evidence Report — Company-Specific & Custom Modes

**Status:** COMPLETED (`AC-B25` .. `AC-B29` verified; awaiting owner Day 12 review before Day 13)

## 1. Summary of Implemented Architecture

### Conditional Company Field, Strict Input Validation & Rollback Controls (`frontend`)
- **UI Components (`CompanyNameField.tsx`, `InterviewTypeGrid.tsx`, `page.tsx`, `setup/page.tsx`):**
  - Created [`frontend/components/interview-trainer/CompanyNameField.tsx`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/components/interview-trainer/CompanyNameField.tsx) rendered conditionally only when `selectedType === "company_specific"` across both the Interview Trainer landing page and setup page (`maxLength={80}` + required `"Company name *"` + explicit disclaimer: *"Questions are AI-generated practice questions, not actual company questions."*).
  - Updated [`InterviewTypeGrid.tsx`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/components/interview-trainer/InterviewTypeGrid.tsx) to support `NEXT_PUBLIC_INTERVIEW_MODE_COMPANY_ENABLED=false`.
- **Server-Side Input Validation (`frontend/lib/interviewServerEngine.ts`):**
  - Updated `CreateInterviewSessionSchema.superRefine` to reject empty, URLs-only (`https://...`, `www...`, bare domain patterns), or unsupported-character `company_name` inputs on `company_specific`, and to require at least 1 `focus_topic` or non-empty `job_description` for `custom`.
  - Updated `plannedToQuestionRecord` and `executeSubmitAnswer` to forward `provenance`, `competency`, `company_name`, and `focus_topics`, and added `provenance_notice`, `requirement_coverage`, and `focus_topic_performance` sections to `executeCompleteSession`, [`InterviewRoom.tsx`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/components/interview-trainer/InterviewRoom.tsx), and [`TrainerInterviewReport.tsx`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/frontend/components/agent/artifacts/TrainerInterviewReport.tsx).

### Deterministic JD Extractor, Grounding Checks & Strategies (`agent-service`)
- **Deterministic JD Extraction & Anti-Hallucination Grounding (`agent-service/crew/company_facts.py`):**
  - `extract_jd_requirements`: Deterministic keyword/clause parser (zero LLM calls) extracting deduplicated `req_1..req_k` items while stripping embedded prompt-injection lines.
  - `extract_company_facts`: Records verified user-supplied facts tagged cleanly as `"user_input"` or `"user_job_description"`.
  - `validate_no_unsourced_company_claims`: Rejects generated text asserting unverified hiring processes/rounds or declarative company policies/tools/values absent from the user-supplied corpus.
- **`CompanySpecificStrategy` (`agent-service/crew/interview_strategies/company_specific.py`):**
  - Allocates slots (`~40%` JD requirement coverage tied to `req_k`, `~30%` role scenarios, `~30%` motivation/fit), falls back transparently when JD is omitted (*"No job description provided — requirements inferred from target role only."*), tags every question `provenance="generated_practice"`, raises `PLANNING_FAILED` without generic fallback if LLM output fails validation twice, and evaluates strictly on `COMPANY_SPECIFIC_DIMENSIONS = ("role_relevance", "jd_requirement_coverage", "clarity", "depth")`.
  - Honors `INTERVIEW_MODE_COMPANY_ENABLED=false` rollback flag.
- **`CustomStrategy` (`agent-service/crew/interview_strategies/custom.py`):**
  - Requires `>= 1` focus topic or job description (`PLANNING_FAILED` / HTTP `400 INVALID_CONFIG` otherwise), assigns slots round-robin guaranteeing coverage of every topic within `planned_question_count`, stays 100% role-agnostic via `SOFTWARE_DENYLIST_TERMS` validation, and builds dynamic rubrics (`topic:<name>` + `"clarity"`) verified in [`interview_validators.py`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/agent-service/crew/interview_validators.py).
- Registered both `"company_specific"` and `"custom"` in [`agent-service/crew/interview_strategies/__init__.py`](file:///c:/Users/vishal/OneDrive/Desktop/Hirelens_ai/hire-lens-ai-resume-builder/agent-service/crew/interview_strategies/__init__.py); all 5 canonical interview modes now map to dedicated backend strategies.

## 2. Verification Results

- **Python Backend Tests (`agent-service/.venv/Scripts/pytest.exe -v agent-service/tests/`):** `196 passed, 26 warnings` (`exit code 0`), including:
  - `test_company_grounding.py`: Deterministic JD extraction with injection removal, user-sourced `company_facts`, and unsourced company-claim rejection.
  - `test_strategy_company.py`: `generated_practice` provenance, JD requirement ties, JD-absent transparent note, no generic fallback after double claim rejection, exact 4 dimensions, and `INTERVIEW_MODE_COMPANY_ENABLED=false`.
  - `test_strategy_custom.py`: Non-software Museum Curator topics coverage (`collection care`, `donor relations`), software jargon blocklist rejection, dynamic `topic:<name>` + `clarity` rubric, and empty topics+JD rejection.
- **Frontend Tests (`tsx`):** **50 passed, 0 failed**:
  - `tests/interviewCompanyConfig.test.ts`: `5 passed`
  - `tests/interviewSessionApi.test.ts`: `4 passed`
  - `tests/interviewAnswerEndpoint.test.ts`: `6 passed`
  - `tests/aptitudeGradingAndUi.test.ts`: `5 passed`
  - `tests/interviewConfigValidation.test.ts`: `6 passed`
  - `tests/interviewTrainerSessionSecurity.test.ts`: `19 passed`
  - `tests/sessionLifecycleBugfix.test.ts`: `5 passed`
- **ESLint (`frontend` Day 12 runtime & test files):** `0 errors` (`4` pre-existing warnings). (`types/agent.ts` contains `16` pre-existing `no-explicit-any` errors outside Day 12 changes.)
- **Production Build (`.\node_modules\.bin\next.cmd build --webpack`):** Compiled cleanly (`35/35` static/dynamic routes, `exit code 0`).
- **TypeScript (`.\node_modules\.bin\tsc.cmd --noEmit`, post-build):** Verified `0` errors.

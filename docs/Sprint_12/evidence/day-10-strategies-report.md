# Sprint 12 — Day 10 Evidence & Verification Report

**Date:** 2026-12-15  
**Scope:** `ModeStrategy` Registry, Technical & HR/Behavioral Question Strategies, Grounding Validators, and Evidence-Required Evaluations (`AC-B14`–`AC-B18`).

---

## 1. Summary of Changes

### Python `agent-service/`
- **`schemas/answer_evaluation.py`** *(new)*: Froze `BAND_LEGEND` (`strong | adequate | weak | not_assessed`), `TECHNICAL_DIMENSIONS = ("correctness", "depth", "reasoning", "trade_offs", "completeness")`, `HR_BEHAVIORAL_DIMENSIONS = ("relevance", "clarity", "structure", "specific_example", "completeness")`, `EvaluationDimension`, and `AnswerEvaluation` (`extra="forbid"`, optional `star_applicable`). Re-exported cleanly from `schemas/interview_contracts.py`.
- **`crew/interview_validators.py`** *(new)*: Implemented `is_answer_too_short` (`< 8` words -> `400 INVALID_ANSWER`), `normalized_jaccard` (`>= 0.8` duplicate rejection), `has_embedded_instructions`, `validate_question_grounding` (rejects absent `resume_project` entities and enforces `SOFTWARE_DENYLIST_TERMS` for non-software roles), `validate_planned_questions`, and `validate_evaluation_evidence` (requires exact dimension tuple matching, prohibits `correctness` in HR, forbids `star_applicable=True` on situational/motivation HR questions, and checks `>= 2` shared content tokens between evidence and candidate answer).
- **`data/curated_hr_questions.json`** *(new)*: Curated 15-item role-agnostic HR/behavioral bank across experience, situational, and motivation categories.
- **`crew/interview_strategies/`** *(new)*:
  - `base.py`: `ModeStrategy` ABC, `delimit_untrusted`, `compute_difficulty_ramp`, `parse_and_validate_evaluation_json`, and `run_validated_llm_call` (at most 1 targeted retry embedding validator feedback).
  - `technical.py`: `TechnicalStrategy` allocating `ceil(50%)` core concepts/focus topics, `floor(25%)` resume-project deep dives when projects exist (else reallocated + `plan_notes`), remainder problem-solving/trade-offs; no silent generic fallback (`PLANNING_FAILED`). Fixed 5-dimension Technical evaluator.
  - `hr_behavioral.py`: `HRBehavioralStrategy` prioritizing experience (`experience`) and situational/motivation (`situational`) mix; falls back transparently to `curated_hr_questions.json` tagged `provenance="curated_standard"` + `plan_notes` warning; fixed 5-dimension HR evaluator with `is_experience_question` gating `star_applicable` and zero `correctness`.
  - `__init__.py`: Strategy registry with `INTERVIEW_STRATEGIES_ENABLED` rollback switch.
- **`tools/interview_tools.py` & `routes/interview.py`**: Extended `evaluate_interview_answer` signature backward-compatibly (`mode`, `rubric`, `job_description`, `candidate_context`); wired `/interview/plan` and `/interview/evaluate` through `get_strategy(req.interview_mode)` and `< 8` word `400 INVALID_ANSWER` pre-check.

### Next.js `frontend/`
- **`types/agent.ts`**: Added optional `format`, `star_applicable`, and `band_legend`.
- **`lib/interviewServerEngine.ts`**: Added `PythonClientHttpError`, passed `question_format` into `/interview/evaluate`, and mapped Python `400 INVALID_ANSWER` cleanly back to HTTP `400` unlocking `phase` back to `awaiting_answer` (without entering `failed_recoverable`).
- **`components/interview-trainer/InterviewRoom.tsx` & `TrainerAnswerFeedback.tsx`**: Surfaced `session.plan_notes` transparency badges and rendered per-dimension qualitative rubric bands (`dimensions`) with grounded evidence quotes.

---

## 2. Automated Verification Results (Observed After Final Edit)

| Check | Command | Outcome | Details |
|---|---|---|---|
| **Backend `pytest`** | `cd agent-service; .\.venv\Scripts\pytest.exe -v` *(unsandboxed)* | **PASS** | **`169 passed, 0 failed`** (`54.09s`), including `test_answer_evaluation_schema.py` (2), `test_interview_validators.py` (4), `test_strategy_technical.py` (4), `test_strategy_hr.py` (2), and updated `test_interview_contracts.py` (8). |
| **Frontend Interview Suites** | `cd frontend; & $tsx` on 7 suites | **PASS (7/7)** | `interviewConfigValidation.test.ts` (6), `interviewSessionApi.test.ts` (4), `interviewAnswerEndpoint.test.ts` (6, incl. `INVALID_ANSWER` 400 unlock test), `trainerArtifacts.test.ts` (15), `sprint10Regression.test.ts` (10), `interviewRoomStateOwnership.test.ts` (10), `interviewTrainerSessionSecurity.test.ts` (19). Zero failures. |
| **ESLint (Day 10 TS/TSX)** | `eslint` on `lib/interviewServerEngine.ts`, `InterviewRoom.tsx`, `TrainerAnswerFeedback.tsx` | **PASS** | **0 errors** (2 pre-existing `react-hooks/exhaustive-deps` warnings). |
| **TypeScript Type Check** | `cd frontend; .\node_modules\.bin\tsc.cmd --noEmit` | **PASS** | Exit `0` (0 errors). |
| **Production Build** | `cd frontend; .\node_modules\.bin\next.cmd build --webpack` | **PASS** | Compiled `26.3s`, `35/35` routes built, exit `0`. |

---

## 3. Acceptance Criteria Status (Day 10)
- **AC-B14 (Role/resume/focus grounded strategy planning):** **PASS** (automated) — verified in `test_strategy_technical.py` & `test_strategy_hr.py`.
- **AC-B15 (Distinct Technical vs HR rubrics with evidence):** **PASS** (automated) — fixed tuples & `>= 2` token evidence check verified in `test_interview_validators.py`, `test_strategy_technical.py`, `test_strategy_hr.py`.
- **AC-B16 (Invalid/duplicate/ungrounded questions rejected):** **PASS** (automated) — Jaccard duplicate `>= 0.8`, absent-project rejection, software deny-list on Teacher/Museum Curator, and `< 8` words `400 INVALID_ANSWER` verified.
- **AC-B17 (No silent generic fallback):** **PASS** (automated) — Technical raises `PLANNING_FAILED` (`502`); HR returns `curated_standard` fallback with explicit `plan_notes` disclosure.
- **AC-B18 (Existing tool tests & voice/typed flows unaffected):** **PASS** (automated) — `test_interview_tools.py` & all frontend hook/STT/TTS/security suites remain green.
- **Manual Real-LLM Walkthrough:** Pending live QA (Day 14).

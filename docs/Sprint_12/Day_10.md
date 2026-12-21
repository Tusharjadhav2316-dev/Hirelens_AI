# Sprint 12 — Day 10 — Technical and HR/Behavioral Question Strategies

> **WORKSTREAM B — Interview Trainer Engine Enhancement** · Status: **PLANNED — not started.** Everything marked *proposed* is a plan; nothing here is implemented. Paths marked ✔ were verified in the repository during this audit; paths marked *(proposed)* do not exist yet.

## 1. Day Title and Objective
**Day 10 — Technical and HR Strategies.** Introduce the `ModeStrategy` registry and implement the Technical and HR & Behavioral strategies: backend planning with role/resume/focus grounding, validators, and mode-specific evaluators with fixed rubrics and evidence-required bands.

## 2. Why This Day Is Necessary
Technical and HR are the two modes whose questions and rubrics differ most in *kind*: correctness-oriented vs example-oriented. Getting the strategy interface right here makes Days 11–12 additive.

## 3. Confirmed Existing Implementation
✔ `tools/interview_tools.py`: `prepare_interview_questions` (types hr/behavioral/technical/mixed), `evaluate_interview_answer(question, answer, resume_text)` (single prompt), `INTERVIEW_GUARDRAIL`, `analyze_role` (registered, previously uninvoked). ✔ `crew/interview_manager.py` follow-up rule/difficulty stepping. ✔ Day 9 `/interview/plan` minimal path and `/interview/evaluate` wrapper. ✔ `agent-service/schemas/*` patterns (`extra="forbid"`).

## 4. Required Changes
Create `crew/interview_strategies/` with a base interface and `technical.py`, `hr_behavioral.py`; slot allocation in code; planner validators (schema, duplicates, difficulty, grounding); evaluators producing `AnswerEvaluation` with fixed dimension names and band-with-evidence; curated HR fallback bank flagged `curated_standard`; extend `evaluate_interview_answer` backward-compatibly (`mode`, `rubric`, `job_description`, `candidate_context` optional params).

## 5. Repository Files Likely To Be Affected
New *(proposed)*: `agent-service/crew/interview_strategies/__init__.py`, `base.py`, `technical.py`, `hr_behavioral.py`, `agent-service/crew/interview_validators.py`, `agent-service/data/curated_hr_questions.json`, `agent-service/schemas/answer_evaluation.py`, tests `test_strategy_technical.py`, `test_strategy_hr.py`, `test_interview_validators.py`, `test_answer_evaluation_schema.py`. Modify ✔ `tools/interview_tools.py` (signature extension; defaults keep existing tests passing), ✔ `agent-service/main.py` (route to strategy registry), `crew/interview_manager.py` (no behaviour change to Sprint 9 route).

## 6. Dependencies and Prerequisite Decisions
Day 9 endpoints and schemas. Decision: the band legend text (doc 05 §B4) frozen before writing prompts. Sample role list for tests (Software Engineer, Data Analyst, ML Engineer, Teacher, Museum Curator).

## 7. Detailed Implementation Sequence
1. Define `ModeStrategy` (`plan`, `evaluate`, `report_sections`) and registry keyed by `interview_mode`. 2. **Technical plan:** inputs role intelligence + focus topics + `candidate_context`; allocate ⌈50%⌉ concept/role slots, ⌊25%⌋ resume-project deep-dives (only if projects exist; otherwise reallocate and add a `plan_notes` entry), remainder problem-solving/trade-off; one batched LLM call returning strict JSON; difficulty ramp by config. 3. **HR plan:** behavioural expectations for the role; mix of experience-type (STAR-suitable) and situational/motivation questions; resume experience grounded; curated fallback on LLM failure (labelled). 4. Validators: non-empty, ≤400 chars, normalised-Jaccard duplicate check (≥0.8 rejects), allowed `category`, valid difficulty, **grounding** (named employers/technologies/projects must appear in `candidate_context`/JD), no embedded instructions. 5. One targeted retry including validator errors; second failure ⇒ `PLANNING_FAILED` (HR → curated fallback, Technical → error). 6. **Evaluators:** Technical dimensions `correctness, depth, reasoning, trade_offs, completeness`; HR dimensions `relevance, clarity, structure, specific_example, completeness` (STAR flag only for experience-type questions; **no** correctness dimension). Prompt places guardrail in system message; question, answer, context in delimited data blocks; model must return JSON validated by `AnswerEvaluation`; each non-`not_assessed` band requires `evidence` that is checked to share ≥N content tokens with the answer; failure ⇒ single retry ⇒ `EVALUATION_FAILED`. 7. Too-short answers (< 8 words typed/transcribed) ⇒ `INVALID_ANSWER` before model call. 8. Set `follow_up_recommended`/`reason` from evaluator output (consumed Day 13). 9. Preserve typed and voice flows (both deliver text to the same endpoint). 10. Golden-fixture tests with canned model outputs (valid, invalid, adversarial).

## 8. API, Schema or Interface Changes
Python `/interview/plan` dispatches by mode; `/interview/evaluate` returns `AnswerEvaluation` (doc 05 §B4). `evaluate_interview_answer` gains optional params; existing positional use unchanged. No frontend contract change beyond rendering `dimensions` bands (Room feedback card extended minimally).

## 9. Security Considerations
Resume/JD/answer as untrusted data in delimited blocks; schema-validated output with `extra="forbid"`; instruction-like text never executed or echoed; length caps; no PII in prompts beyond `candidate_context`; logs omit content; per-call timeout 25 s, ≤1 retry; calls counted against `trainerCalls`.

## 10. Failure Handling
LLM unavailable: HR → curated labelled fallback (UI note "Standard question — not personalised"); Technical → `PLANNING_FAILED` with retry. Invalid JSON/validator fail ×2 → error, no partial plan stored. Evaluator failure → answer kept, recoverable. Missing resume → role-based plan with explicit note.

## 11. Testing Strategy
IT-05, IT-06, IT-07, IT-09, IT-15, IT-16, IT-18, IT-28 (unit/golden level). Table tests: dimension names exact per mode; HR evaluation never contains `correctness`; STAR flag only on experience questions; grounding rejects a question naming an absent project; evidence-less band rejected; duplicate detection; role-agnostic test (Teacher/Museum Curator ⇒ no software terms from a deny-list); plan size equals requested count; backward-compat tests for the extended tool signature (existing `test_interview_tools.py` passes unchanged).

## 12. Manual QA Checklist
☑ Technical & HR/Behavioral `ModeStrategy` registry + evaluators verified with canned valid/invalid/adversarial fixtures (live key walkthrough pending Day 14) ☑ Project-slot allocation & reallocation (`plan_notes`) verified ☑ Evidence-grounded evaluation dimensions (`TECHNICAL_DIMENSIONS` / `HR_BEHAVIORAL_DIMENSIONS`, zero `correctness` in HR, STAR only on experience prompts) verified ☑ Prompt-injection delimiters & deny-list verified ☑ Duplicate Jaccard `>= 0.8` & `< 8` words `INVALID_ANSWER` verified.

## 13. Acceptance Criteria
AC-B14: questions come from the backend strategy, role/resume/focus grounded. AC-B15: Technical and HR use distinct rubrics with required evidence. AC-B16: invalid/duplicate/ungrounded questions are rejected. AC-B17: no silent generic fallback (HR fallback labelled; Technical errors). AC-B18: existing interview tool tests and voice/typed flows unaffected.

## 14. Definition of Done
Strategy registry + two strategies, validators, evaluators and tests merged; Day 9 minimal planner replaced for these two modes.

## 15. Explicit Out-of-Scope Items
Aptitude, Company-specific, Custom (Days 11–12), follow-up generation (Day 13), report (Day 13), live web research, UI redesign.

## 16. Rollback Considerations
Registry falls back to the Day 9 minimal planner via `INTERVIEW_STRATEGIES_ENABLED=false`; strategy files are additive.

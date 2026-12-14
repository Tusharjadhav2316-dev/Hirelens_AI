# Sprint 12 — Day 11 — Aptitude and Logic Engine

> **WORKSTREAM B — Interview Trainer Engine Enhancement** · Status: **PLANNED — not started.** Everything marked *proposed* is a plan; nothing here is implemented. Paths marked ✔ were verified in the repository during this audit; paths marked *(proposed)* do not exist yet.

## 1. Day Title and Objective
**Day 11 — Aptitude and Logic Engine.** Implement the aptitude strategy: deterministic parametric generators and solvers for quantitative and logical items, LLM-assisted verbal MCQs with self-consistency verification (labelled), server-held answer keys, deterministic grading, explanations, topic-level results and timing.

## 2. Why This Day Is Necessary
Aptitude is objective: an LLM judging arithmetic is the wrong tool and teaches wrong answers when it errs. Determinism where it is possible (and honest labelling where it is not) is the day's core requirement. The backend today has **no aptitude capability at all** (Issue C).

## 3. Confirmed Existing Implementation
✔ Nothing aptitude-specific in `agent-service` (grep confirmed no aptitude tool). ✔ UI card "Aptitude & Logic" exists in `InterviewTypeGrid.tsx` and currently maps to `mixed`. ✔ Day 9 `private/answerKeys` sub-doc convention; Day 10 strategy interface; `time_per_question_seconds` stored.

## 4. Required Changes
Create generators/solvers; MCQ builder (4 unique options, exactly one correct); numeric-entry format; verbal pipeline with two-pass verification; answer-key storage and server grading; explanation builder; per-category results; UI: render MCQ options/numeric input inside the existing question area (no redesign).

## 5. Repository Files Likely To Be Affected
New *(proposed)*: `agent-service/crew/interview_strategies/aptitude.py`, `agent-service/tools/aptitude_generators/{__init__,quantitative,logical,verbal}.py`, `agent-service/schemas/aptitude.py`, tests `test_aptitude_generators.py`, `test_aptitude_solvers.py`, `test_aptitude_grading.py`, `test_aptitude_verbal_verification.py`; `frontend/components/interview-trainer/AptitudeAnswerInput.tsx`. Modify ✔ `InterviewRoom.tsx` (render `format:"mcq"|"numeric"`), and `frontend/app/api/interview/session/[sessionId]/answer/route.ts` *(created Day 9, proposed)* (deterministic grading path, no Python LLM call).

## 6. Dependencies and Prerequisite Decisions
Days 9–10. Decision OQ-10 (verbal aptitude: ship as "model-asserted" or defer — default ship, labelled; defer first if schedule slips per R-12-15).

## 7. Detailed Implementation Sequence
1. Categories: Quantitative — percentages, ratios/proportion, averages, time & work, speed-distance-time, simple/compound interest, number series; Logical — series/pattern, syllogisms (set-logic evaluator), ordering/ranking puzzles (brute-force permutation solver), coding-decoding (rule-based); Verbal — vocabulary/grammar/reading-comprehension MCQs. 2. Generators take a `seed` and `difficulty`; produce `{text, options|numeric, answer, trace, explanation}`; **pure functions**, same seed ⇒ same item. 3. Solvers independently recompute the answer from the item parameters (not from the generator's own answer path) for verification in tests and at plan time. 4. MCQ construction: plausible distractors from common error patterns (e.g., percentage base mix-ups); options unique; exactly one equals the solver's answer; shuffle by seed. 5. Verbal: LLM proposes MCQ + key + rationale; second independent LLM call solves **without seeing the key**; accept only if answers agree; mark `verification:"model_asserted"`; disagreement ⇒ discard & regenerate (bounded 2). 6. Plan: allocate categories across `planned_question_count` evenly, difficulty per config; persist presented items in `question_plan` (no key) and keys/explanations in `private/answerKeys`. 7. Answer endpoint: grade by comparing `selectedOption`/`numericValue` to the key (numeric tolerance rule per item, default exact for integers, ±0.01 for decimals); **no LLM call**; store `time_taken_ms`, `within_time`. 8. Coaching mode: return `correct`, correct option and explanation immediately; Mock: hide until report. 9. Explanations: templated from solver trace for deterministic items; LLM phrasing only for verbal, constrained to the known key. 10. Report data: per-category correct/total, average time, item review. 11. UI: option buttons / numeric field in the existing Room question panel; timer from `time_per_question_seconds` (soft; late answers are accepted and flagged `within_time:false`). 12. Ensure aptitude ignores JD/company/resume (explicit in plan notes).

## 8. API, Schema or Interface Changes
Question `format:"mcq"|"numeric"`, `options[]`; `SubmitAnswerRequest.selectedOption|numericValue`; `AptitudeResult` (doc 05 §B4). `private/answerKeys` document schema. No new routes.

## 9. Security Considerations
Answer keys and explanations never leave the server before grading (checked by network inspection test IT-13); `GET session` omits `private`; grading server-side only; seeds are server-generated (not client-supplied); numeric inputs bounds-checked; deterministic generators have no external input beyond seed/difficulty (no code evaluation).

## 10. Failure Handling
Generator/solver mismatch at plan time ⇒ item discarded and regenerated (bounded); persistent mismatch ⇒ category skipped with plan note; verbal verification failing twice ⇒ replaced by a deterministic item. Answer submitted after time limit ⇒ accepted, flagged. Planner cannot fill the count ⇒ `PLANNING_FAILED` (never padding with ungraded items).

## 11. Testing Strategy
IT-11 (200 seeds × category: recomputed solver answer == key; options unique; one correct; same seed same item), IT-12 (LLM call count 0 for quantitative/logical), IT-13 (no key leakage), IT-14 (timing and per-category totals equal persisted data). Property tests for solvers (brute-force cross-check for ordering puzzles; set-logic syllogism truth table). Verbal verification tests with canned model outputs (agree/disagree/malformed). Frontend: MCQ/numeric input component tests; double-submit guard.

## 12. Manual QA Checklist
☐ Aptitude session of 8: mix of categories, exactly one correct option each ☐ Recompute 5 answers by hand ☐ Correct and wrong answers graded properly; coaching shows explanation, mock hides until report ☐ Reload mid-session keeps items and timer state sensibly ☐ Network tab: no key before submit ☐ Verbal items carry the "AI-assisted verification" label ☐ Report shows per-category accuracy and time.

## 13. Acceptance Criteria
AC-B19: quantitative and logical correctness determined by deterministic solvers, verified over 200 seeds/category. AC-B20: answer keys server-only. AC-B21: aptitude evaluation makes zero LLM calls for deterministic items. AC-B22: verbal items are labelled model-asserted and pass the two-pass check. AC-B23: topic-wise results and timing match persisted data. AC-B24: no aptitude item is presented without a validated key.

## 14. Definition of Done
Aptitude strategy, generators, grading, UI inputs and tests merged; the UI card now produces a real aptitude interview.

## 15. Explicit Out-of-Scope Items
Adaptive per-category difficulty beyond configured ramp, image-based puzzles, proctoring, leaderboards, large curated question banks, coding/problem-solving execution sandbox.

## 16. Rollback Considerations
Disable via `INTERVIEW_MODE_APTITUDE_ENABLED=false` (card shows "coming soon", no session created); generators are pure modules with no data dependencies.

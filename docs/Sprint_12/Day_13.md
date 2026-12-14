# Sprint 12 — Day 13 — Personalization, Follow-Ups, Coaching/Mock and Reporting

> **WORKSTREAM B — Interview Trainer Engine Enhancement** · Status: **PLANNED — not started.** Everything marked *proposed* is a plan; nothing here is implemented. Paths marked ✔ were verified in the repository during this audit; paths marked *(proposed)* do not exist yet.

## 1. Day Title and Objective
**Day 13 — Personalization, Follow-Ups and Reporting.** Harden resume/JD personalisation end to end, enable controlled adaptive follow-ups with separate counters, make Coaching vs Realistic Mock change real behaviour, wire speech/visual signals into persistence, and replace the hardcoded final report with a server-generated report built only from persisted data.

## 2. Why This Day Is Necessary
This day removes the last fabricated outputs (Issue B), completes the adaptive loop that the server already has rules for but the UI never reached (Defect I), and makes the two training styles truthful rather than labels.

## 3. Confirmed Existing Implementation
✔ `interview_manager.py` follow-up rule (`_should_ask_follow_up`), difficulty stepping, `MAX_FOLLOW_UPS_PER_QUESTION`, `MAX_RETRIES_PER_QUESTION`. ✔ `generate_follow_up_question`, `generate_interview_report`, `complete_trainer_session` (unused by the Room). ✔ `schemas/speech_signals.py`, `visual_signals.py`, `lib/speech/computeSpeechSignals.ts`. ✔ Room report literals (to remove). ✔ Days 9–12 engine.

## 4. Required Changes
(1) Enable follow-ups in the answer endpoint per doc 04 §7. (2) Training-style response shaping (hide evaluation in mock; retry in coaching). (3) Persist `speechSignals`/`visualSignals` per answer (validated). (4) `POST /interview/follow-up` and `/interview/report` in Python; `/complete` persists the report. (5) Remove report literals; Room renders `TrainerReport` with unavailable states. (6) Grounding/validator hardening across modes; golden regression across all five modes. (7) Incomplete/abandoned/failed handling.

## 5. Repository Files Likely To Be Affected
Modify ✔: `agent-service/crew/interview_manager.py` (follow-up eligibility using separate counters; remove `[-1]` assumptions), ✔ `tools/interview_tools.py` (`generate_follow_up_question`, `generate_interview_report` extended), ✔ `main.py`, `frontend/app/api/interview/session/[sessionId]/answer/route.ts` *(created Day 9, proposed)*, `…/complete/route.ts`, ✔ `InterviewRoom.tsx` (render server report; send signals; retry UI in coaching only), ✔ `frontend/components/agent/artifacts/TrainerInterviewReport.tsx` *(verify it is the renderer used by the Room; otherwise the Room's inline report component)*, ✔ `frontend/types/agent.ts`. New *(proposed)*: `agent-service/crew/interview_report.py`, `agent-service/schemas/trainer_report.py`, tests `test_follow_up_policy.py`, `test_trainer_report_builder.py`, `test_training_style_behaviour.py`, `frontend/tests/interviewReportRendering.test.ts`.

## 6. Dependencies and Prerequisite Decisions
Days 9–12. Decision: follow-up caps per doc 04 §7 (≤1 per base, ≤⌊N/2⌋ total, never in aptitude, never nested). Report band legend frozen (doc 05).

## 7. Detailed Implementation Sequence
1. **Follow-ups:** after evaluation, eligibility = `follow_up_recommended` ∧ `follow_ups_for_base<1` ∧ `follow_ups_used<⌊planned/2⌋` ∧ mode≠aptitude ∧ time remains ∧ the parent is a base question. Python `/interview/follow-up` receives the parent question, answer, `follow_up_reason`, `candidate_context`, and **all prior question texts**; output validated (non-duplicate, grounded in answer/context). Persist as `kind:"follow_up"` with `parentId`; `phase=awaiting_followup`. After a follow-up answer → always `advance`. 2. **Counters:** `base_completed` increments only for base answers; `follow_ups_used` separately; completion when `base_completed==planned`. 3. **Coaching vs Mock:** response builder (server): coaching ⇒ include evaluation + `retryOffered` (≤1; both attempts stored; no improvement metric invented); mock ⇒ `evaluation:null`, no retry, neutral next-question transition. Aptitude coaching returns correct answer/explanation; mock hides. 4. **Signals:** Room sends `speechSignals`/`visualSignals` (computed client-side as today) to `/answer`; server validates with existing `extra="forbid"` models and bounds, persists on the answer record; typed answers have none (stored as `null`). 5. **Report:** Python `build_report(session)`: overview from persisted fields; per-question review; dimension counts per mode; strengths/improvements only when ≥1 evaluation supports them (store supporting question ids); aptitude per-category counts/time; focus-topic performance; `delivery` only from persisted signals (average WPM = mean of per-answer WPM, fillers summed, pauses summed; `answersMeasured` shown); `visual` only if camera enabled and signals persisted; next-practice suggestions from weakest dimensions/topics by deterministic mapping; disclaimer. Optional LLM narrative sentence limited to restating counts (validator: must not introduce numbers absent from the data). 6. `report_status`: complete / partial (abandoned or missing evaluations, listing which) / unavailable (<1 evaluated answer); failed/abandoned sessions are never rendered as completed. 7. **Room:** delete literal report construction; render `TrainerReport` (existing report component) with "not available" placeholders; show provenance/disclaimer. 8. Hardening: run the cross-mode golden suite; adversarial model outputs (always `follow_up_recommended:true`, duplicate follow-ups, invented numbers in narrative). 9. Persist-then-evaluate ordering preserved; retry endpoint for failed evaluation/report. 10. Delete session path verified to remove report/answers/private docs.

## 8. API, Schema or Interface Changes
`POST /api/interview/session/{id}/answer` full behaviour (doc 05 §B3); `/complete` returns `TrainerReport` (§B6); Python `/interview/follow-up`, `/interview/report` (§B5). `SpeechSignals`/`VisualSignals` models unchanged.

## 9. Security Considerations
Signals validated and bounded; derived numbers computed server-side from persisted data (client cannot supply report values); report endpoint owner-only; narrative validator prevents invented metrics; follow-up prompts include prior questions as data; logs without content; idempotent complete (no double generation cost).

## 10. Failure Handling
Follow-up generation fails ⇒ skip follow-up and advance (logged), never block the session. Report generation fails ⇒ session stays `in_progress`/`failed_recoverable` with "Generate report" retry; answers intact. Session abandoned ⇒ partial report on demand. Missing signals ⇒ sections omitted (not zero-filled). Evaluation missing for some answers ⇒ `partial` listing them.

## 11. Testing Strategy
IT-04, IT-20 (triggers/caps/no nesting/no duplicates), IT-21 (style behaviour), IT-22/23, IT-25 (report truthfulness incl. grep that literals `145`, `0.95` and fixed strengths strings are gone), IT-26 (delivery means equal persisted data), IT-27 (no numeric score fields), IT-31 (signals persisted; typed path works with `NullSpeechProvider`), IT-32 (adversarial always-follow-up cannot exceed caps). Python: report builder table tests for complete/partial/unavailable; narrative validator rejects unseen numbers.

## 12. Manual QA Checklist
☐ Coaching session: weak answer → feedback, 1 retry (both attempts in report), possible follow-up ☐ Mock session: no feedback during, full report at end ☐ Total turns never exceed N + ⌊N/2⌋ ☐ Voice session (if provider key exists; else typed + mark voice **blocked**) → report delivery numbers match a manual calc from stored signals ☐ Camera off → no visual section ☐ Abandon at Q3 → partial report listing unanswered ☐ Kill the evaluator (invalid key) mid-session → answer persisted, retry works ☐ Compare every report sentence with raw answers for fabrication.

## 13. Acceptance Criteria
AC-B30: resume and JD context demonstrably influence questions and evaluation in all applicable modes. AC-B31: follow-ups obey triggers/caps and never change the base count. AC-B32: Coaching and Mock behave differently as specified. AC-B33: the final report contains no hardcoded values; every number traces to persisted data. AC-B34: incomplete/failed sessions yield partial/unavailable reports, never a full-looking one. AC-B35: speech/visual signals persisted and used only when measured.

## 14. Definition of Done
Follow-up engine, style behaviour, signals persistence, report generator and Room rendering merged; fabricated report removed; cross-mode golden suite green.

## 15. Explicit Out-of-Scope Items
New voice features, emotion/confidence analysis, numeric readiness score, cross-session progress analytics (the landing page "Your Progress" panel is not changed here), PDF export.

## 16. Rollback Considerations
Follow-ups disabled via `INTERVIEW_FOLLOWUPS_ENABLED=false` (flows continue without them); report falls back to `unavailable`-with-per-question-notes — **never** to the old hardcoded report.

# Sprint 12 — Day 14 — Interview Trainer Integration and QA (Workstream B Acceptance)

> **WORKSTREAM B — Interview Trainer Engine Enhancement** · Status: **PLANNED — not started.** Everything marked *proposed* is a plan; nothing here is implemented. Paths marked ✔ were verified in the repository during this audit; paths marked *(proposed)* do not exist yet.

## 1. Day Title and Objective
**Day 14 — Interview Trainer Integration and QA.** Run the full acceptance suite for all five modes, count semantics, personalisation, follow-ups, persistence/resumption, reports, voice/typed regression, security and build checks; produce the Interview Trainer acceptance report and unresolved-defect list; close the sprint checklist.

## 2. Why This Day Is Necessary
Per-day checks cannot prove the integrated system is coherent: the defects this sprint removes were all *integration* defects (stream mismatch, ownership, count drift). A single integrated acceptance run, recorded as pass/fail/blocked, is the only honest evidence.

## 3. Confirmed Existing Implementation
Everything from Days 8–13 *(proposed, implemented by this day)* plus ✔ existing voice stack (`useInterviewMicrophone`, `useVoiceActivityDetection`, `useInterviewAudioPlayer`, `useInterviewCamera`, `lib/speech/*`, STT/TTS routes) and ✔ the regression suites listed in doc 06 §6.

## 4. Required Changes
No feature work. Execute tests, fix only blocking defects discovered, document the rest; finalise docs (changelog, ADR deltas, deployment checklist); record the acceptance report for both workstreams in the sprint checklist (doc 09) **keeping architecture-approved / implemented / tests-passed / manual-QA-passed / deployment-verified as separate statuses**.

## 5. Repository Files Likely To Be Affected
Read/execute: all `agent-service/tests/*`, all `frontend/tests/*.test.ts`. New docs *(proposed)*: `Sprint_12/evidence/workstream-b-acceptance-report.md`, `…/unresolved-defects.md`; update `09_Sprint_Acceptance_Checklist.md`, `10_Index_and_Change_Log.md`, `20_Decision_Log.md`, `01_Master_Roadmap.md` (close-out written **only from verified results**).

## 6. Dependencies and Prerequisite Decisions
Days 9–13 complete. LLM key for real-model QA; speech provider key for voice QA (**if absent, voice-dependent items are recorded as BLOCKED and the sprint cannot claim voice verified**); dev Firebase project; second test account.

## 7. Detailed Implementation Sequence
1. Run all suites: `pytest -v`; every `npx tsx tests/*.test.ts`; `npm run build`; type check. 2. Execute IT-01…IT-33 with evidence. 3. **Mode matrix:** for each of 5 modes × {coaching, mock} run a full session with counts 3, 5 and 8 (typed) → verify count, plan, state transitions, report. 4. API-level runs for 10 and 15 questions. 5. **Personalisation:** same role with/without resume and JD → compare plans. 6. **Persistence:** refresh at each phase; pause/resume; abandon; delete; history list; legacy session open. 7. **Voice/typed regression:** typed always; voice only with provider (else BLOCKED); mic denied path; camera off/on. 8. **Security:** cross-user attempts (IT-29), forged payloads (`userId`, status, signals), injection set (resume/JD/answer/company), key-leak greps (answer keys in network traces and bundle), log review for content leakage. 9. **Cost/loop:** adversarial model stub (always follow-up; always invalid JSON) → caps/retries hold; count calls per session and compare with the budget in doc 04 §12. 10. **Performance sampling:** time plan creation, per-answer evaluation, report (record p50/p95 over 10 runs; targets, not guarantees). 11. Triage failures: fix blockers (data loss, security, wrong grading), list the rest. 12. Update docs; write acceptance reports; hold final owner review.

## 8. API, Schema or Interface Changes
No new interfaces. Verify the implemented contracts equal doc 05 Part B; record deltas in the change log.

## 9. Security Considerations
Any of the following **blocks** acceptance unconditionally: cross-user session access, answer-key exposure, unauthenticated trainer endpoint, secret/PII in logs, client-trusted scoring or session state, report values not traceable to persisted data.

## 10. Failure Handling
Failures are recorded with reproduction and severity; a blocker keeps the sprint **not accepted**. BLOCKED (missing credentials/emulator) is a distinct status and is **not** converted to pass.

## 11. Testing Strategy
Full matrix above plus the regression set. Evidence stored under `Sprint_12/evidence/`. Pass/fail/blocked per AC-B1…AC-B35.

## 12. Manual QA Checklist
☐ All five modes complete in both training styles ☐ Counts honoured (3/5/8 UI; 10/15 API) ☐ Resume/JD personalisation visible ☐ Follow-ups within caps ☐ Refresh/pause/resume/abandon/delete correct ☐ Reports contain only supported data; missing data shown as unavailable ☐ Voice (or BLOCKED) and typed flows ☐ No cross-user access ☐ No literal report values left in the frontend ☐ Sprint 9/10 Agent text interview and all other features unaffected ☐ Dark mode/mobile spot-check of Room and report.

## 13. Acceptance Criteria
AC-B36: all AC-B1…AC-B35 recorded pass/fail/blocked with evidence. AC-B37: zero open blocker defects. AC-B38: build/type/regression suites green (pre-existing failures documented, none introduced). AC-B39: voice regression executed or explicitly BLOCKED. AC-B40: docs updated; unresolved defects list delivered.

## 14. Definition of Done
Acceptance reports written; unresolved defects listed; sprint checklist statuses updated separately (architecture approved → implemented → tests passed → manual QA passed → deployment verified); owner approval requested. **Implementation completeness is asserted only from the recorded results.**

## 15. Explicit Out-of-Scope Items
New features, UI redesign, long-term memory, cross-session analytics, Career Roadmap, Payments, new providers.

## 16. Rollback Considerations
Per-feature flags (`INTERVIEW_ENGINE_V2`, `INTERVIEW_STRATEGIES_ENABLED`, `INTERVIEW_FOLLOWUPS_ENABLED`, per-mode flags) allow staged disablement; v2 Firestore fields are additive; deleting a session removes all derived data.

# Sprint 12 — Day 08 — Session Engine Audit

> **WORKSTREAM B — Interview Trainer Engine Enhancement** · Status: **COMPLETED (Audit & Evidence Only — Awaiting Owner Review Gate).** Executed at commit `dc3acc8` with zero application source modifications. See `evidence/interview-defect-inventory.md`, `evidence/interview-dependency-map.md`, and `evidence/interview-baseline-test-report.md`.

## 1. Day Title and Objective
**Day 08 — Session Engine Audit.** Re-verify Issues A–E and the additional defects F–L against the repository as it stands after Workstream A, run the interview regression baseline, and produce the confirmed issue inventory and implementation dependency map. Documentation and tests-as-evidence only.

## 2. Why This Day Is Necessary
The Workstream B plan rests on a static reading of code that may change (the repository changes between audit and implementation). Re-running the audit prevents building Days 9–13 on a stale picture — the exact failure that affected Sprint 8's documentation.

## 3. Confirmed Existing Implementation
Verified at documentation time (re-verify today): ✔ landing `app/dashboard/interview-trainer/page.tsx` (`handleStartInterview` ≈L113; type mapping ≈L120–128; template questions ≈L137–163), ✔ `setup/page.tsx` (≈L63–96, `hasJd` ≈L143), ✔ `components/interview-trainer/InterviewRoom.tsx` (`MAX_QUESTIONS_PER_SESSION=5` ≈L22; parser `artifact_generated` ≈L166; report literals ≈L226–290), ✔ `InterviewSettingsCard.tsx` (`QuestionCountOption = 3|5|8`), ✔ `InterviewTypeGrid.tsx` (5 ids), ✔ `agent-service/schemas/trainer_session.py`, ✔ `crew/interview_manager.py` (`MAX_QUESTIONS_PER_SESSION=15`, `questions_asked[-1]`), ✔ `crew/manager.py` Route 4t, ✔ `main.py` `ChatRequest` handling, ✔ `tools/interview_tools.py`, ✔ `lib/interviewTrainerSessionService.ts`, `app/api/interview/session/route.ts`.

## 4. Required Changes
No application changes. Produce: (1) confirmed defect inventory with reproduction steps; (2) dependency map (who calls whom); (3) list of existing tests that encode defective behaviour; (4) updated plan notes if the code differs from the audit; (5) baseline test report.

## 5. Repository Files Likely To Be Affected
Read-only (all ✔ above). New docs *(proposed)*: `Sprint_12/evidence/interview-defect-inventory.md`, `…/interview-dependency-map.md`, `…/interview-baseline-test-report.md`.

## 6. Dependencies and Prerequisite Decisions
Workstream A review gate passed (recommended). LLM provider key available if the repro steps need real model output; otherwise run reproductions with the tools' documented no-key fallback and say so.

## 7. Detailed Implementation Sequence
1. Baseline: run all interview-related suites listed in doc 06 §6 plus `npm run build`; record. 2. **Issue A:** read option types; create sessions with 3, 5, 8; log `questions_asked.length` in Firestore/API response; walk the Room to its end; record where it stops. Confirm `ChatRequest`/session schema has no count field. 3. **Issue B:** list every report field; classify each as computed-from-data or literal (grep for numeric literals in report assembly). 4. **Issue C:** tabulate UI ids → landing mapping → setup-page vocabulary → API enum → Python `Literal`s; confirm where aptitude/custom are lost. 5. **Issue D:** grep question-text templates; confirm no call to `prepare_interview_questions` at creation. 6. **Issue E:** trace what resume/JD/focus/company data reaches (a) the session POST, (b) `/api/agent/chat`; record that none do. 7. **Defects F–L:** capture a real `/api/agent/chat` NDJSON response (browser DevTools) and compare event shape to the Room parser; submit an answer for Q2 and read which question the server evaluated; check whether `speech_signals` appear anywhere server-side; check whether `analyze_role` is ever invoked; check whether the updated session is emitted. 8. List existing tests asserting current behaviour (e.g. cap at 5, template mapping). 9. Draw the dependency map: pages → helpers → routes → Python functions → tools → schemas. 10. Re-confirm the entry-point list (landing, setup, any Agent "Prep Interview" quick action) and decide the single canonical `createInterviewSession` call site. 11. Update `04_Interview_Trainer_Architecture.md` notes where reality differs; log deltas in the Decision Log.

## 8. API, Schema or Interface Changes
None. Confirms assumptions behind doc 05 Part B.

## 9. Security Considerations
Reproductions use test accounts only; do not paste candidate data into evidence files; no secrets in logs/evidence.

## 10. Failure Handling
If a defect is **no longer present** (code changed), mark it `RESOLVED-BEFORE-SPRINT` with the commit that fixed it and remove its planned work; if an unexpected new defect appears, add it with severity and decide placement within Days 9–13 without adding days.

## 11. Testing Strategy
Evidence-based: each defect has a reproduction that a coding agent can re-run, ideally encoded as a **failing test written in Day 9** (listed here as the target tests: IT-02, IT-19, IT-25 and the Defect F parser test).

## 12. Manual QA Checklist
☑ Every issue A–E and defect F–L has status CONFIRMED / RESOLVED / NEW with evidence (`evidence/interview-defect-inventory.md`, plus `NEW-1`, `NEW-2`, `NEW-3`) ☑ Baseline report committed (`evidence/interview-baseline-test-report.md`) ☑ Dependency map reviewed (`evidence/interview-dependency-map.md`) ☑ List of tests to update agreed (AC-B4 & AC-B5 verified).

## 13. Acceptance Criteria
AC-B1: confirmed issue inventory complete with reproductions. AC-B2: dependency map exists. AC-B3: baseline results recorded. AC-B4: tests that encode defects identified. AC-B5: no application code changed.

## 14. Definition of Done
Inventory, map and baseline committed to docs; Days 9–13 notes adjusted to any difference; owner informed of changes.

## 15. Explicit Out-of-Scope Items
Fixing any defect, refactoring, UI edits, new schema.

## 16. Rollback Considerations
Documentation-only — nothing to roll back.

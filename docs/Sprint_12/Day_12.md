# Sprint 12 — Day 12 — Company-Specific and Custom Modes

> **WORKSTREAM B — Interview Trainer Engine Enhancement** · Status: **PLANNED — not started.** Everything marked *proposed* is a plan; nothing here is implemented. Paths marked ✔ were verified in the repository during this audit; paths marked *(proposed)* do not exist yet.

## 1. Day Title and Objective
**Day 12 — Company-Specific and Custom Modes.** Add the company name input and strategies for Company-Specific and Custom/Role-Specific interviews, with provenance labelling, JD-requirement coverage, focus-topic-derived rubrics, and role-agnostic behaviour.

## 2. Why This Day Is Necessary
These modes are where hallucination risk is highest (invented company facts, hardcoded software roles). The day's value is in constraints: separating verified/user-supplied facts from generated practice content, and making the engine genuinely role-agnostic.

## 3. Confirmed Existing Implementation
✔ UI cards "Company Specific" and "Custom / Role-Specific" in `InterviewTypeGrid.tsx`; ✔ **no company input exists anywhere in the Trainer UI** (grep: no `company` field in landing/setup); ✔ setup page has a JD textarea and role/focus inputs (JD currently unused by backend); ✔ `analyze_role` tool; ✔ Day 10 strategy interface and validators.

## 4. Required Changes
Add `company_name` field to the existing setup UI for Company mode only; implement `company_specific.py` and `custom.py` strategies; provenance labels; JD requirement extraction (deterministic keyword extraction first, LLM only to phrase); grounding rules for company claims; custom rubric builder from focus topics.

## 5. Repository Files Likely To Be Affected
Modify ✔: `frontend/components/interview-trainer/InterviewConfigForm.tsx` (used by `setup/page.tsx`) **and** `InterviewSettingsCard.tsx` (used by the landing page) — the two flows use different config components (itself evidence of Defect L); add the conditional company field on whichever path remains after Day 9's unification, ✔ `frontend/app/dashboard/interview-trainer/setup/page.tsx`, ✔ `…/page.tsx`, ✔ `InterviewRoom.tsx` (provenance label line). New *(proposed)*: `agent-service/crew/interview_strategies/company_specific.py`, `custom.py`, `agent-service/crew/company_facts.py`, tests `test_strategy_company.py`, `test_strategy_custom.py`, `test_company_grounding.py`, `frontend/tests/interviewCompanyConfig.test.ts`.

## 6. Dependencies and Prerequisite Decisions
Days 9–10. Decision ADR-12-15 (no live research). OQ-10 not relevant. JD handling reuses `candidate_context`/JD limits from Day 9.

## 7. Detailed Implementation Sequence
1. UI: when mode = Company Specific, show **Company name** (required, ≤80 chars) and keep optional role/JD; helper text "Questions are AI-generated practice questions, not actual company questions." 2. Server validation: company required for that mode; trim/charset check; reject URLs-only values. 3. **Company plan:** inputs company name, role, optional JD, candidate context; extract JD requirements deterministically (keyword extractor) into `requirements[]`; slots: ~40% requirement-coverage questions (each tied to a named requirement), ~30% role-scenario, ~30% motivation/fit questions framed around the *user-supplied* company name only. 4. `company_facts[]`: allowed only from user-supplied text with `source` (`user_job_description`/`user_input`); validator **rejects** any generated statement presenting company policy/hiring process/culture as fact (pattern + model-output check: assertions containing the company name with verbs like "requires/hires/values/uses" not traceable to supplied text ⇒ rewrite as a question or reject). 5. Every question `provenance:"generated_practice"`; UI shows the label once per session and in the report. 6. **Custom plan:** inputs target role (any), `focus_topics`, optional JD, objective; slots distributed across topics round-robin; at least one question per topic; rubric = one dimension per topic (`topic:<name>`) + `clarity`; works for non-technical roles; validate that custom has ≥1 topic or a JD. 7. Evaluators: Company = `role_relevance, jd_requirement_coverage, clarity, depth` (+ requirement id in evidence); Custom = per-topic dimensions. 8. Role-agnostic tests (deny-list of software terms for non-software roles). 9. Plan notes when JD absent ("requirements inferred from role only"). 10. Report sections: Company — requirement coverage table, provenance note; Custom — focus-topic performance.

## 8. API, Schema or Interface Changes
`CreateInterviewSessionRequest.companyName` (conditional), `focusTopics`, `jobDescription`; question `grounding`/`provenance`; evaluation dimensions per mode (doc 05 §B1–B4). No new routes.

## 9. Security Considerations
Company name and JD are untrusted data (injection-tested); no outbound web requests (no SSRF surface); output validators prevent fabricated company claims; company name not logged with user id in analytics; JD stored with the session (user-deletable).

## 10. Failure Handling
Company missing ⇒ 400. LLM unavailable ⇒ `PLANNING_FAILED` (no generic fallback for these modes). JD absent ⇒ proceed with role-based plan and say so. Unsupported language/characters ⇒ validation error. Validator rejects company-claim text twice ⇒ error, not a rewritten claim.

## 11. Testing Strategy
IT-08, IT-10, IT-17, IT-18, IT-28 for these modes. Tests: required-company validation; every Company question tagged `generated_practice`; canned model output with "Google requires 5 rounds…" rejected; requirement extraction deterministic on fixtures; Custom topic coverage (≥1 per topic); Custom without topics/JD ⇒ 400; non-technical role deny-list; evaluation dimensions exact; frontend conditional-field test (company appears only in Company mode).

## 12. Manual QA Checklist
☐ Company mode, role "Business Analyst", company "Acme Corp", JD pasted → questions reference JD requirements, no invented facts about Acme ☐ Label visible ☐ Custom with role "Museum Curator", topics "collection care, donor relations" → both covered, no software content ☐ Custom with no topics/JD blocked ☐ Resume present vs absent behaviours ☐ Prompt-injection JD ignored.

## 13. Acceptance Criteria
AC-B25: company name collected, persisted and required for Company mode. AC-B26: company-specific questions are labelled generated practice questions and contain no unsourced company facts. AC-B27: Custom mode covers every focus topic and supports non-technical roles. AC-B28: rubrics are mode-appropriate and evidence-required. AC-B29: adding a new role requires no code change.

## 14. Definition of Done
Two strategies, minimal UI field, validators and tests merged; all five modes now backed by distinct backend strategies.

## 15. Explicit Out-of-Scope Items
Live company research, scraping Glassdoor/LinkedIn, salary data, company-culture claims, interview-experience databases.

## 16. Rollback Considerations
`INTERVIEW_MODE_COMPANY_ENABLED=false` hides the card; strategies are additive modules; company field is conditional and removable.

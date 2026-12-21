# Sprint 12 — Workstream B: Interview Trainer Engine Architecture

> PROPOSED (NEW) unless marked EXISTING. The existing Interview Trainer UI, voice stack, authenticated Firestore session API/persistence and `interview_manager.py` lifecycle are **extended, not rebuilt**. The existing `/api/interview/session` route and `users/{uid}/interviewTrainerSessions/{sessionId}` collection are reused; see `11_GitHub_Source_Review_Addendum.md`. No new CrewAI agents (the deterministic router remains; `.kickoff(` still has zero call sites).

## 1. Root-cause summary (why the engine is "fake" today)
The browser currently creates fallback/template questions and sends client-held session context through the shared agent-chat path. Separately, an authenticated Firestore session API already persists sessions and turns. The core issue is split ownership and weak coordination between evaluation, persistence and progression—not absence of persistence. The backend engine (Sprint 9/10) is therefore mostly unreachable from the Trainer UI (audit §3). The fix is a change of **ownership**, not more UI:

| Responsibility | Today | Sprint 12 |
|---|---|---|
| Question planning | Browser templates | **Backend planner** (`/interview/plan`) |
| Authoritative session state | Firestore session API exists, but room evaluation path also posts client-held context | **Existing Firestore via Next.js Admin routes** (extended; server validates each turn) |
| Answer evaluation | Agent route, last-question bug, one prompt | **Mode-specific evaluators**, evaluated against the **server-known active slot** |
| Next-step decision | Browser `index++` | **Server returns next action** (`question \| follow_up \| complete`) |
| Report | Browser literals | **Server report from persisted answers** |
| Frontend | Everything | Presents, captures audio/typing, applies server responses |

## 2. Overall architecture (Workstream B)
```
 Browser  /dashboard/interview-trainer (landing) ─┐  both flows now call the SAME
          /dashboard/interview-trainer/setup  ────┤  createSession(config) client helper
          /dashboard/interview-trainer/room  (EXISTING UI + voice hooks, state driven by server responses)
   │
   │ POST /api/interview/session            EXISTING route; additive behavior/schema
   ▼
 Next.js (verifyAuth → uid)
   ├─ validate SessionConfig (zod)  ── reject unsupported values
   ├─ build candidate_context from posted resume (bounded summary)             NEW
   ├─ internal JWT ──► agent-service  POST /interview/plan                      NEW (FastAPI)
   │        analyze_role (EXISTING tool, finally invoked) + planner + validators
   │        ◄── { role_intelligence, question_plan[], answer_keys? }
   ├─ Admin write: users/{uid}/interviewTrainerSessions/{sid}                   EXISTING collection, extended doc
   └─ Admin write: …/{sid}/private/answerKeys   (aptitude only, never returned to client)   NEW
   ▼ { session (sanitised), firstQuestion }

 per answer:
 POST /api/interview/session/{sid}/answer   NEW   { questionId, answerText, clientRequestId, speechSignals?, visualSignals?, timeTakenMs }
   ├─ verifyAuth → uid ; load session by path users/{uid}/…/{sid} (ownership structural)
   ├─ idempotency: clientRequestId already processed → return stored result
   ├─ phase lock (transaction): awaiting_answer → evaluating   (rejects double submit / wrong question)
   ├─ evaluate:  aptitude → deterministic check (Next.js or Python, no LLM)
   │             others   → internal JWT ► agent-service POST /interview/evaluate  (mode-specific rubric)
   ├─ decide next: follow-up rule | advance | complete   (server code, deterministic)
   │             follow-up → agent-service POST /interview/follow-up
   ├─ transaction: append answer+evaluation, update counters/phase/difficulty
   └─ response { evaluation (per training style), next:{type,question?}, progress, sessionStatus }

 POST /api/interview/session/{sid}/complete  NEW → agent-service POST /interview/report → persist report → return
 GET  /api/interview/session[/{sid}]        EXISTING (extended fields) — list, resume, history
 DELETE /api/interview/session/{sid}        NEW/confirm — owner delete
```
The Sprint 10 `/api/agent/chat` Route 4t trainer branch is **left in place, unmodified** (the AI Career Agent text flow depends on Sprint 9 behaviour); the Room simply stops using it. Defects F/G are therefore fixed by *not using* the broken path, with the root bug in `interview_manager.py` (`questions_asked[-1]`) also corrected so the legacy path is no longer wrong.

## 3. Canonical session configuration (extends `InterviewTrainerSession`)
Existing fields kept: `session_id, target_role, interview_type, difficulty, training_mode, role_intelligence, question_index, questions_asked, answers_given, voice_enabled, camera_enabled, status, started_at, completed_at, final_report`.

| New field | Type | Purpose | Notes |
|---|---|---|---|
| `interview_mode` | `technical \| hr_behavioral \| aptitude \| company_specific \| custom` | **Source of truth** for strategy/rubric/report. Matches the five UI cards 1:1 | Fixes Issue C |
| `interview_type` (existing) | unchanged enum | Legacy compatibility for Sprint 9/10 tools & old docs. **Derived** from `interview_mode` by one backend function `legacy_interview_type(mode)` (technical→technical; hr_behavioral→behavioral; company_specific→role_specific; custom→role_specific; aptitude→`mixed` *for legacy readers only*) | Never used for strategy |
| `planned_question_count` | int 1–15 | **Base** questions only. UI offers 3/5/8 today; preserve those options and persist/enforce the selected value | Fixes Issue A |
| `time_per_question_seconds` | int | Persisted so resume doesn't change it; enforced as a soft limit client-side, **recorded** server-side via `time_taken_ms` | UI offers 2/3/5 min |
| `focus_topics` | list[str] ≤8, each ≤60 chars | Planner input | Fixes Issue E |
| `company_name` | str ≤80 \| null | Required for `company_specific` | New UI input |
| `job_description` | str ≤6000 \| null | Planner/evaluator grounding; stored so resume is stable | Retention note below |
| `candidate_context` | `{skills[], projects[], experience[], education[], source, content_hash, built_at}` | **Bounded summary** built server-side from the resume at creation; used for all generation. Resume itself is not stored | See ADR-12-09 |
| `answer_mode` | `voice \| typed` | Derived from existing `voice_enabled` + fallback usage; informational | |
| `question_plan` | `PlannedQuestion[]` | Authoritative base-question list (see doc 05) | |
| `base_completed`, `follow_ups_used` | int | Separate counters | Fixes count semantics |
| `phase` | enum (below) | Sub-state of `status` | Existing `status` values unchanged |
| `last_request_id` | str | Idempotency | |
| `schema_version` | int (=2) | Migration-on-read for v1 sessions | |

**Entry-point unification:** both the landing page and the setup page call one client helper `createInterviewSession(config)`; the duplicated template-question code is **deleted** (not repaired). The setup page's separate `interviewType` vocabulary is replaced by `interview_mode`.

**Legacy sessions (schema v1):** on read, `interview_mode` is derived (technical→technical, behavioral/hr→hr_behavioral, mixed/role_specific→custom), `planned_question_count = len(questions_asked)` (capped 15), `question_plan = questions_asked` marked `source:"legacy_client_template"`, and the report is labelled "generated before Sprint 12" — **no data is discarded**.

## 4. Planner architecture (backend-owned)
```
 SessionConfig + candidate_context + JD
        │
        ▼
 analyze_role(role, JD, resume summary)     EXISTING tool, now actually called → role_intelligence (honest evidence_basis/assumptions)
        │
        ▼
 ModeStrategy registry  (one class per mode, same interface)
   plan(config, ctx, role_intel) → PlannedQuestion[]            ← allocates slots
   evaluate(question, answer, ctx) → AnswerEvaluation
   report_sections(session) → ReportSection[]
        │
        ▼
 validators (deterministic): schema (Pydantic extra=forbid) · non-empty · length · duplicate (normalised Jaccard ≥ 0.8) ·
                             difficulty enum · category ∈ allowed · aptitude: key present & options valid ·
                             grounding: any named employer/technology must appear in context or JD  (see §8)
        │ fail → ONE targeted retry with the validator's error text → fail again → PLANNING_FAILED (no silent generics)
        ▼
 question_plan (persisted)
```
**Slot allocation.** Competency coverage is decided in code, not by the model: e.g. technical = ⌈50%⌉ role/focus-topic concepts, ⌊25%⌋ resume-project deep-dives (only if `candidate_context.projects` non-empty, else reallocated and **stated** in `plan_notes`), remainder problem-solving; difficulty ramps `beginner→…` according to `difficulty` with at most one step change across the plan. One LLM call plans all slots (batched) to bound cost; follow-ups are generated lazily.
**Fallback policy.** HR/behavioral may fall back to a **curated, mode-verified** bank of universal questions, each flagged `provenance:"curated_standard"` and the UI shows "Standard question — not personalised". Aptitude never needs the LLM for quantitative/logical (deterministic generators). Technical/company/custom: **no fallback** → controlled error (`PLANNING_FAILED`, HTTP 502) with a retry button. A generic fallback is never labelled personalised.

## 5. Mode strategies

| Mode | Question sources | Formats | Evaluation | Report emphasis |
|---|---|---|---|---|
| **technical** | role intelligence + focus topics + resume projects/skills (grounded) | open-ended; concept; scenario; trade-off; debugging | rubric: correctness, depth, reasoning, trade-offs, completeness — qualitative bands + evidence quote | topic-wise, project-explanation gaps |
| **hr_behavioral** | role behavioural expectations + resume experience; curated fallback | open-ended behavioural/situational | rubric: relevance, clarity, structure (**STAR flagged only for experience-type questions**), specific example, completeness. **No technical-correctness dimension.** | STAR adherence, example specificity |
| **aptitude** | **deterministic generators** (quantitative: percentages, ratios, averages, time-work, speed-distance, simple/compound interest, number series; logical: series, syllogisms (set-logic checker), ordering puzzles (brute-force solver), coding-decoding rules) + verbal MCQs from LLM with **two-pass self-consistency** and label `verification:"model_asserted"` | MCQ (4 options) and numeric entry | **Deterministic**: compare with server-held `answer_key`; no LLM judgement of correctness. LLM used only to phrase an explanation of a *known-correct* answer; explanation for deterministic items is templated from the solver trace | per-category accuracy, time per question, correct answers + explanations |
| **company_specific** | `company_name` + optional JD + role; **no live web research in Sprint 12** (cost/latency; unverifiable) | open-ended role-relevant practice | rubric = role rubric + JD requirement coverage; no invented company grading rules | JD-requirement coverage; clearly labelled "AI-generated practice questions, not actual company questions" |
| **custom** | target role + `focus_topics` + optional JD; objective statement | open-ended / scenario; any role incl. non-technical | rubric derived from focus topics (each topic becomes a dimension) | focus-topic performance |

**Company facts vs generated content.** `company_facts[]` may contain only statements traceable to user-supplied text (`source:"user_job_description"` or `"user_input"`). Every question carries `provenance ∈ {generated_practice, curated_standard, deterministic_generator}`; the UI shows a one-line provenance note in Company mode.

## 6. Answer evaluation contract
All non-aptitude modes return the same envelope (Pydantic `extra="forbid"`):
`AnswerEvaluation { question_id, mode, dimensions: [{name, band: strong|adequate|weak|not_assessed, evidence}], strengths[], improvements[], suggested_direction, follow_up_recommended: bool, follow_up_reason?, evaluator_version }`.
**Bands, not numbers** — consistent with Sprint 9/10 ADRs (no numeric interview score; avoids confusion with the ATS score and avoids false precision). Band meanings are defined once (doc 05 §Evaluation): *strong* = fully addressed with specific supporting content in the answer; *adequate* = addressed with gaps; *weak* = largely unaddressed or incorrect; *not_assessed* = insufficient input (e.g., answer shorter than N words → `ANSWER_TOO_SHORT`, evaluation withheld rather than guessed). Each band requires an `evidence` string that must be a substring-grounded paraphrase of the answer; evidence-less bands fail validation. **Aptitude** returns `AptitudeResult { correct: bool, selected, correct_option, explanation, category, time_taken_ms, within_time }`.
No claim of objectivity: the report footer states evaluations are AI-assisted coaching feedback.

## 7. Follow-ups, counts and training styles
Counters: `base_completed` (counts toward `planned_question_count`), `follow_ups_used` (separate). Rules:
- A follow-up is considered only when the evaluator sets `follow_up_recommended` **and** `follow_ups_for_this_base < 1` **and** `follow_ups_used < ⌊planned/2⌋` **and** mode ≠ aptitude **and** time budget remains.
- The follow-up must not duplicate any prior question (Jaccard check) and is generated from the specific gap/claim (`follow_up_reason`), grounded in the answer text or resume context.
- Never a follow-up to a follow-up; the next action after a follow-up answer is always `advance`.
- Session ends when `base_completed == planned_question_count` (follow-ups never extend the base count); absolute ceiling `planned + ⌊planned/2⌋ ≤ 22` total turns.
- Reports list follow-ups as part of their parent question.
| | **Coaching** | **Realistic Mock** |
|---|---|---|
| Evaluation shown to the user after each answer | **Yes** (strengths, improvements, suggested direction) | **No** — stored, hidden until the report |
| Retry of the same question | 1 allowed (existing `MAX_RETRIES_PER_QUESTION`); both attempts stored; no invented improvement metric | Not offered |
| Follow-ups | Yes (rule above) | Yes (interviewer behaviour), neutral tone, no hints |
| Aptitude | Show correct answer + explanation immediately | Reveal only in report |
Same engine, same endpoints: the **response builder** strips/keeps `evaluation` according to `training_mode`; this is server-side so the client cannot request hidden feedback early.

## 8. Resume / JD context pipeline and prompt-injection posture
1. Browser posts the resume payload (it is client state) **only at session creation**. 2. Server builds `candidate_context` (deterministic extraction first; ≤ 3,000 chars; no contact details, no free-text address/phone/email). 3. Only `candidate_context`, `job_description` (≤ 6,000 chars) and `focus_topics` are passed to the model, inside clearly delimited data blocks with the existing guardrail in the **system** prompt (`INTERVIEW_GUARDRAIL`). 4. Resume/JD/answers are untrusted data: instruction-like text is neither executed nor echoed; outputs are validated against Pydantic schemas with `extra="forbid"`; free-text fields are length-capped. 5. **Grounding validator:** for resume-derived questions, named entities (projects/employers/technologies) must appear in `candidate_context`; otherwise the question is rejected. 6. If resume is absent, `candidate_context.source="none"` and the plan notes "no resume — questions are role-based"; the UI states it.
Minimal-exposure: names of people, contact data, and the raw resume are not sent to the model or stored in the session.

## 9. State machine (server-authoritative)
```
                    create (valid config)
  [setup] ───────────────────────────────► phase: planning ──ok──► [ready]
     ▲                                          │ fail
     │ retry plan                               ▼
     └───────────── failed_recoverable ◄────────┘          (status stays "setup"; nothing partial persisted)

  [ready] ──start──► status: in_progress / phase: awaiting_answer ◄──────────────────────────────┐
        awaiting_answer ──submit(answer, requestId)──► evaluating  (lock; duplicates return stored result)
        evaluating ──ok──► decision:
              ├─ follow-up warranted ─► awaiting_followup (phase) ──submit──► evaluating ─► advance
              ├─ more base questions ─► awaiting_answer ─────────────────────────────────────────┘
              └─ base_completed == planned ─► reporting ──ok──► status: completed
        evaluating ──evaluator error──► failed_recoverable (answer ALREADY persisted; retry re-runs evaluation only)
        any in_progress ──pause──► status: paused ──resume──► previous phase
        any non-terminal ──leave/timeout──► status: abandoned  (no completed report; partial report possible)
        reporting ──error──► failed_recoverable (session stays in_progress; "Generate report" retry)
```
Rules: a session is **completed** only after a report is persisted; `abandoned`/failed sessions never render as completed; answers already submitted are never lost when a later model call fails (persist-then-evaluate ordering: the raw answer is written in the lock transaction, the evaluation is written after).

## 10. Final report (server-generated)
Sections (each present only when its inputs exist): overview (mode, role, style, planned vs answered, duration from persisted timestamps) · per-question review (question, answer excerpt, evaluation bands/evidence — hidden-in-mock values revealed here) · dimension summary (distribution of bands across answered questions, **counts not percentages**) · strengths/improvements **only if** supported by ≥1 evaluation citing them · aptitude: per-category correct/total, time, explanations · resume/project areas needing stronger explanations (from evaluations flagged `project_explanation`) · focus-topic performance (custom/technical) · **delivery metrics only from persisted `speech_signals`** (WPM, filler counts, pauses — each shown with its source and count of answers measured; omitted entirely if none) · visual metrics only if camera enabled **and** signals persisted · recommended next practice (derived from weakest dimensions/topics via deterministic mapping) · provenance/disclaimer line.
`report_status`: `complete` (all planned base questions evaluated) · `partial` (abandoned or some evaluations missing; lists exactly which) · `unavailable` (< 1 evaluated answer). No "readiness %", no invented strengths.

## 11. Voice / speech — preserve, connect, don't expand
Existing (in code): `useInterviewMicrophone`, `useVoiceActivityDetection`, `useInterviewAudioPlayer`, `useInterviewCamera`, `lib/speech/*` (`SpeechProviderAdapter`, Sarvam/Null providers, `computeSpeechSignals`), `/api/interview/stt|tts`. Live-provider behaviour is **UNVERIFIED** (no key). Sprint 12 changes limited to: (a) send `speechSignals`/`visualSignals` to the **new answer endpoint** where they are validated (`extra="forbid"`, numeric bounds) and persisted (fixes Defect H); (b) feed transcript text into the same answer flow as typed text; (c) regression tests. No new voice features, no emotion/confidence claims.

## 12. Security, cost and reliability
| Topic | Design |
|---|---|
| Auth/ownership | `verifyAuth` → `uid`; session docs addressed by path `users/{uid}/…`; answer keys in a `private` sub-document that no GET route returns; never trust client `userId`, scores, or session state |
| Input validation | zod at Next.js; Pydantic at Python; size caps (answer ≤ 8,000 chars, JD ≤ 6,000, topics ≤ 8) |
| Prompt injection | §8; plus evaluators receive the answer as data and must emit schema-valid JSON; injection attempts get a normal evaluation (tested) |
| LLM calls per session | 1 plan + ≤ N evaluations (non-aptitude) + ≤ ⌊N/2⌋ follow-ups + 1 report narrative. Aptitude: 0 evaluation calls |
| Limits | existing `MAX_QUESTIONS_PER_SESSION=15`; retries ≤ 1 per LLM call, none on schema failure beyond the single targeted retry; per-call timeout 25 s; per-session wall-clock cap 90 min then auto-`abandoned`; per-user daily trainer-call budget (`TRAINER_DAILY_CALL_LIMIT`, default 120; separate field in the existing `agentUsage/{date}` doc so interview use can't starve Agent chat) |
| Duplicate requests | `clientRequestId` idempotency + phase lock (transaction) |
| Logging | ids, mode, phase, latencies, counts; **never** answer text, resume, JD, or transcript |
| Retention | session docs owner-deletable (`DELETE`); delete removes the `private` sub-doc; no raw audio/video ever stored (unchanged Sprint 10 rule); `job_description` and `candidate_context` are deleted with the session |
| Cost drivers (qualitative, no prices) | tokens for planning (largest single call), per-answer evaluation (scales with answer length — capped), report narrative |

## 13. Diagrams index
Overall (§2) · question generation & evaluation flow (§4 + §2 per-answer) · mode-specific evaluation (§5 table + doc 05 contracts) · state machine (§9) · error/recovery (§9 + doc 06 failure matrix).

---

## 14. Day 08 Audit Addendum (Verified Implementation Deltas — 2026-12-15)
Re-verification of HEAD (`dc3acc8`) on Day 08 confirmed Issues A–E and Defects F–L, plus three codebase deltas relative to the initial plan (see `evidence/interview-defect-inventory.md` and `evidence/interview-dependency-map.md`):
1. **`prepare_interview_questions` ceiling (`10` vs `15`):** `agent-service/tools/interview_tools.py:50` clamps `safe_count = max(1, min(10, count))`, whereas `crew/interview_manager.py:18` and §12 specify `MAX_QUESTIONS_PER_SESSION = 15`. Day 10 must align `prepare_interview_questions` (and `test_interview_tools.py:21-33`) to support up to 15 planned questions.
2. **Landing progress/history numeric score leakage (`NEW-2`):** `YourProgressCard.tsx:12-32` (`averageScore` fallback `77` and category percentage bars) and `RecentSessionsList.tsx:22-36` read forbidden `final_report.overall_score` / `final_report.score` fields. Day 13 UI consolidation must migrate both to qualitative band summaries matching §10 and ADR-12-14.
3. **Canonical entry point & Agent Workspace separation (`NEW-3`):** Only `interview-trainer/page.tsx` and `interview-trainer/setup/page.tsx` call `createTrainerSession`; `agent/page.tsx:70-74` routes into legacy Sprint 9 `interview_session` and omits `config.count`. Trainer setup routes will consolidate onto a single canonical `createInterviewSession` helper on Days 9–13.

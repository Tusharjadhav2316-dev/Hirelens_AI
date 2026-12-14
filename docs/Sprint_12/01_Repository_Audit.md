# Sprint 12 — Current Repository Audit

> Evidence-based inventory produced by direct inspection of the supplied repository (`Hirelens_AI-main`, post-Sprint-11 code). Every conclusion cites a file/symbol. Where a claim could not be confirmed it is marked **UNVERIFIED**. Older documentation was **not** trusted: where it disagrees with the code, the code wins and the disagreement is recorded in §6.
>
> Classification key: **EF** existing & functional · **EI** existing but incomplete · **ENI** existing but not integrated · **MOCK** demo/hardcoded · **NEW** Sprint 12 work · **FUT** out of scope.

## 1. Documentation-state findings (read first)
| Finding | Evidence | Consequence |
|---|---|---|
| Two versions of the Sprint 11 docs exist: the reference ZIP's `Sprint_11/*` and the repository's `docs/Sprint_11/*` (at least 12 files differ, e.g. `00_Sprint_11_Master_Plan.md`, `06_Decision_Log_UI.md`, `Day_09_Job_Search/Day_09.md`, `Day_10_Interview_Trainer/Day_10.md`). | `diff -rq` of both trees | The **repository copy** is treated as current; the reference ZIP is used for structure/style only. |
| `01_Master_Roadmap.md` still shows Sprint 10 and Sprint 11 as "🟦 Planned", yet code for both is present (`app/dashboard/interview-trainer/*`, `components/job-search/*`, Sprint 11 components). | roadmap rows 46–48 vs. file tree | Roadmap close-out for Sprints 10–11 was never recorded. This package **does not claim they are complete**; it records "implementation present in repository, close-out unrecorded" and asks the owner to confirm (Open Question OQ-01). |
| Roadmap slot 12 is "Premium SaaS Features & Payments". | roadmap row 49 | Sprint 12 as briefed **displaces** Payments (→ 12b). Logged as a roadmap amendment + ADR-12-01. |
| Sprint 11's `05_Job_Search_Boundary.md` mandated *empty states and no demo data*. The shipped Job Search page uses `DEMO_JOB_LISTINGS`. | `components/job-search/DemoJobs.ts`; `app/dashboard/job-matcher/page.tsx` | The Sprint 11 boundary was **not** honoured in code. Sprint 12 Day 1 must treat the demo data as a defect, not as design. |

## 2. Workstream A — Job Search (as it exists today)

### 2.1 Trace: UI → data source
```
app/dashboard/job-matcher/page.tsx   ("use client", route /dashboard/job-matcher)
  ├─ imports DEMO_JOB_LISTINGS  from components/job-search/DemoJobs.ts          [MOCK]
  ├─ useState filters (JobFilterState), tab ("listings" | "ai-matched")
  ├─ filter/sort executed IN THE BROWSER over the demo array
  ├─ savedJobIds     ← localStorage["hirelens_saved_jobs"]                       [EI: browser-only]
  ├─ applications    ← localStorage["hirelens_tracked_applications"]             [EI: browser-only]
  ├─ handleApplyClick(job) → creates ApplicationRecord{status:"Applied"} and
  │      opens the tracker drawer. It does NOT open job.applyUrl.                  [MOCK/defective]
  └─ "AI Matched Jobs" tab → <JDMatcherPanel resume={resume}/> (real, paste-a-JD)  [EF]
```
There is **no network call** to any job source anywhere in this path. Grep for `fetch(` in `job-matcher/page.tsx` and `components/job-search/*` returns nothing relevant (**verified**).

### 2.2 Component / symbol inventory
| Path | Role | Status |
|---|---|---|
| `components/job-search/DemoJobs.ts` | `DEMO_JOB_LISTINGS` — hardcoded array, each with a literal `matchScore` and `isBestMatch` | **MOCK** |
| `components/job-search/JobTypes.ts` | `JobListing`, `JobFilterState`, `ApplicationRecord`, `ApplicationStatus` ("Applied" \| "Under Review" \| "Interview" \| "Offer" \| "Rejected") | EF (types) — but encodes provider-impossible fields (see §2.4) |
| `components/job-search/JobCard.tsx` | Card + "Quick Apply" button (`onApplyClick`) | EI |
| `components/job-search/SearchBar.tsx`, `FilterChipsRow.tsx` | Query + filter UI | EI (local state only) |
| `components/job-search/SavedJobsCard.tsx`, `ApplicationTrackerCard.tsx`, `TrackApplicationsDrawer.tsx` | Saved/tracker UI | EI (localStorage-backed) |
| `components/job-search/AIMatchingPromoCard.tsx`, `JobSearchHeader.tsx` | Chrome | EF |
| `components/resume-builder/JDMatcherPanel.tsx` | Resume-vs-pasted-JD matching UI | **EF — must be preserved** |

### 2.3 Where each number on screen comes from
| UI value | Source today | Verdict |
|---|---|---|
| Listing title/company/location/salary/skills | Literal strings in `DemoJobs.ts` | MOCK |
| `matchScore` ring (e.g. "92% Match") | Literal number per demo job — **not computed from the resume** | MOCK |
| "Best Match" pill | `isBestMatch` literal | MOCK |
| Experience / Company-type filters | Compared against demo fields `experienceLevel` / `companyType` | MOCK (no real provider supplies `companyType`) |
| Saved jobs, applications | `localStorage` (per-browser, per-device, not per-user) | EI — **not authenticated, not durable, shared by anyone using the browser** |
| Application "Applied" status | Created on button click | **Defective** — records an application the user may never have submitted |

### 2.4 Existing matching infrastructure (reuse candidates)
| Asset | Detail | Reuse verdict |
|---|---|---|
| `lib/jdMatcher.ts` → `analyzeJobMatch(resume, jdText): JobMatchResult` | Returns `{matchScore, matchedKeywords, missingKeywords, sectionMatch{skills,experience,projects}, keywordDensity}`. Splits JD into required vs. preferred sections; preferred keywords weighted `0.5`, others `1.0`; `matchScore = round(weightedMatch/totalWeight*100)` (lines ~121–205). Pure, deterministic, synchronous. | **Reuse as the scoring core.** |
| `lib/keywordExtractor.ts` | Keyword/skill extraction used by ATS and the matcher | Reuse |
| `app/api/internal/jd-match/route.ts` | Wraps `analyzeJobMatch`; authenticated by **internal JWT** (`verifyInternalJwt.ts`), i.e. callable only by `agent-service` | **Not usable from the browser.** The new public endpoint must call `analyzeJobMatch` in-process. |
| `lib/atsEngine.ts`, `atsAnalyzer.ts` | Deterministic ATS scoring | Not reused for job match (different question); **must not** be relabelled |
| Resume source | `contexts/ResumeContext.tsx` — **client React state**, not server-persisted (confirmed, unchanged since Sprint 8). `lib/historyService.ts` persists *snapshots*. | A match request must carry the resume payload (request-scoped), or reference a history snapshot owned by the caller |

### 2.5 Persistence & auth inventory
| Item | Finding |
|---|---|
| Auth | `lib/verifyAuth.ts` (Firebase ID token → `uid`) — **EF**; used by `app/api/agent/chat`, `app/api/interview/*`. Internal JWT: `lib/verifyInternalJwt.ts`. |
| Server Firestore access | `lib/firebaseAdmin.ts` (Admin SDK). Precedents: `lib/agentUsageService.ts` (transaction-based daily counter, `users/{uid}/agentUsage/{date}`), `app/api/interview/session/route.ts` (Admin write of `users/{uid}/interviewTrainerSessions/{id}`). |
| Client Firestore access | `lib/firebase.ts` + `lib/historyService.ts`, `profileService.ts` (client SDK). |
| Firestore **security rules** | **No `firestore.rules` file exists in the repository** (`find` returned none). Rules for any collection — existing or new — are therefore **UNVERIFIED** and live (if anywhere) in the Firebase console. See Risk R-12-07. |
| Saved jobs / applications collections | **Do not exist.** Only localStorage. |

### 2.6 Agent-side job search (separate, disconnected path)
`agent-service/tools/job_search_tools.py` + `tools/providers/base.py` define a Python `JobProviderAdapter` Protocol, `NullJobProvider`, and a minimal `NormalizedJobListing` (title, company, location, source, url, relevant_skills). `crew/manager.py` **Route 5** calls it and the Agent Workspace renders a `job_result_card` with a "not connected" state (EF as a graceful null path). It shares **no code and no schema** with the Job Search page. Two disjoint job schemas therefore exist (§2.2 `JobListing` vs. Python `NormalizedJobListing`).

### 2.7 Job Search — gap summary
| Required capability | State |
|---|---|
| Real listings | **NEW** (none) |
| Server endpoint | **NEW** (no `/api/jobs/*` route exists — route inventory §5) |
| Provider adapter (TS) | **NEW** (a Python Null adapter exists but is not on this path) |
| Real match score | **NEW** wiring over existing `analyzeJobMatch` |
| Durable saved jobs | **NEW** (localStorage only) |
| Durable application tracking | **NEW** (localStorage only) |
| Apply opens external URL | **NEW** (currently does not) |
| Caching / quota control | **NEW** |
| Provider attribution | **NEW** (required by the chosen provider's terms — see doc 02) |

## 3. Workstream B — Interview Trainer (as it exists today)

### 3.1 Entry points and lifecycle (verified by reading the code)
```
ENTRY 1  app/dashboard/interview-trainer/page.tsx  (landing, handleStartInterview L113–)
ENTRY 2  app/dashboard/interview-trainer/setup/page.tsx  (handleConfirmAndSave L63–)   ← second, divergent setup flow
   both:  build 5 hardcoded template questions in the browser  →  createTrainerSession()
          → POST /api/interview/session (Admin write)  →  router → /room?sessionId=…
ROOM     components/interview-trainer/InterviewRoom.tsx  (client state machine)
   answer: POST /api/agent/chat { trainer_session: <whole session from browser>, speech_signals, visual_signals }
           → agent-service main.py → crew/manager.py Route 4t → interview_manager.process_trainer_answer
           → NDJSON stream (artifact + message_delta events)
   advance: handleContinueInterview — pure client-side index++ over the pre-built questions
   finish:  client assembles the report object locally (L~226–290)                       [MOCK values]
```

### 3.2 Verification of the five reported issues (A–E)
| Issue | Status vs. current repo | Evidence |
|---|---|---|
| **A — fixed question limit** | **CONFIRMED, worse than described.** UI offers `QuestionCountOption = 3 \| 5 \| 8` (`InterviewSettingsCard.tsx` L5) — *not* 5/10/15. Landing builds a 5-item template array then `.slice(0, questionCount)` (`page.tsx` L163) so **8 yields 5**. Setup page builds a fixed 5 and ignores the count entirely. `InterviewRoom.tsx` L22 `MAX_QUESTIONS_PER_SESSION = 5` and L215 stops at it. The server separately has `MAX_QUESTIONS_PER_SESSION = 15` (`crew/interview_manager.py` L18). `InterviewTrainerSession` (`schemas/trainer_session.py` L19–50) has **no field for planned question count, time per question, focus topics, JD, company or resume**, so the chosen count is never persisted and cannot survive a resume. | cited lines |
| **B — hardcoded report metrics** | **CONFIRMED.** Room report assembly contains literals: `avg_words_per_minute: 145`, `total_fillers: 4`, `face_detected_ratio: 0.95` (L257–264), plus fixed strengths/readiness strings. The server's `complete_trainer_session` / `generate_interview_report` exist but are **not invoked** by the Room. | `InterviewRoom.tsx` |
| **C — interview-type mismatch** | **CONFIRMED.** UI ids (`InterviewTypeGrid.tsx`): `technical`, `behavioral`, `aptitude`, `company_specific`, `custom`. Landing maps technical→technical, behavioral→behavioral, company_specific→`role_specific`, **aptitude and custom→`mixed`** (`page.tsx` L120–128). Backend `InterviewTrainerSession.interview_type` is `hr\|behavioral\|technical\|mixed\|role_specific`; `prepare_interview_questions` accepts `hr\|behavioral\|technical\|mixed`. There is **no aptitude capability anywhere in the backend.** The setup page uses a *different* local `interviewType` vocabulary. | cited |
| **D — frontend-generated questions** | **CONFIRMED in both entry points.** Question text is a template string interpolating `targetRole` and `focusTopics[0]`. The backend tool `prepare_interview_questions` is never called at session creation. | `page.tsx` L137–163; `setup/page.tsx` L66–96 |
| **E — incomplete personalization** | **CONFIRMED.** The Room sends **no resume and no job description** to the agent (`grep resume InterviewRoom.tsx` → none). The setup page collects `jobDescription` but uses only `length > 20` to label `evidence_basis` (`setup/page.tsx` L143) and never persists/sends it. `role_intelligence` is **fabricated client-side** (hardcoded summary/competencies) — the backend `analyze_role` tool is registered but never invoked (`tools/__init__.py`; no call site). Focus topics influence one template string at most. **No company-name input exists in the UI at all.** | cited |

### 3.3 Additional defects found by this audit (not in the brief)
| ID | Defect | Evidence | Severity |
|---|---|---|---|
| **F** | **Stream-protocol mismatch.** The Room parses `event.event === "artifact_generated"` and `event.data.artifact` (`InterviewRoom.tsx` L166); the server emits `{"type":"artifact","artifact":{…}}` (`crew/manager.py` L545; `schemas/events.py`; `lib/agentStreamClient.ts`). The condition can never be true, so the feedback object the Room builds is always empty/fallback. | cited | **Critical** |
| **G** | **Wrong question evaluated.** `process_trainer_answer` evaluates `session.questions_asked[-1]` (`interview_manager.py` L248, also L137/L222). The Room posts the *whole pre-built list*, so the server always evaluates the **last** template question, not the one on screen. | cited | **Critical** |
| **H** | **Speech/visual signals discarded.** The Room sends `speech_signals`/`visual_signals` (L139–140, L180–181) but `ChatRequest`/`main.py` do not read them and `process_trainer_answer` takes no such parameter. | `main.py`, `interview_manager.py` (no matches) | High |
| **I** | **Server adaptive state is disconnected.** Follow-ups, difficulty steps and the updated `trainer_session` are returned from Python (`manager.py` L446, L485) but only `artifact`/`message_delta` events are pushed to the stream. Client progression is local. The server's adaptive engine therefore has no effect on what the user sees next. | `manager.py` L430–447 | High |
| **J** | **Client-held session is trusted.** The entire session (questions, history, status) is posted from the browser to a stateless service on every answer; nothing the engine produces is persisted by that path. | `main.py` L57–82 | High (violates "no frontend trust") |
| **K** | **Evaluation is not mode-aware.** `evaluate_interview_answer(question, answer, resume_text)` has one prompt for every mode and no JD/rubric input. | `interview_tools.py`; `_evaluate_trainer_answer` | Medium |
| **L** | **Two divergent setup flows** produce differently-shaped sessions (§3.1); they even use different config components (`InterviewSettingsCard.tsx` on the landing page, `InterviewConfigForm.tsx` + `RoleInput.tsx` on the setup page). | `page.tsx` L10, `setup/page.tsx` L18–23 | Medium |

### 3.4 Reusable Interview Trainer assets
| Asset | Path | Verdict |
|---|---|---|
| Session schema + status values | `agent-service/schemas/trainer_session.py` | **Extend, do not duplicate** |
| Session lifecycle, follow-up rule, difficulty stepping, ceilings (`MAX_FOLLOW_UPS_PER_QUESTION=1`, `MAX_RETRIES_PER_QUESTION=1`) | `crew/interview_manager.py` | Reuse logic; fix `[-1]` indexing |
| Question/evaluation/report tools + `INTERVIEW_GUARDRAIL` | `tools/interview_tools.py` | Extend (backward-compatible signatures) |
| Persistence service & route (Admin write, ownership via `users/{uid}/` path) | `lib/interviewTrainerSessionService.ts`, `app/api/interview/session/route.ts` | Extend |
| Internal-JWT proxy to Python | `app/api/agent/chat/route.ts`, `lib/verifyInternalJwt.ts`, `agent-service/auth.py` | Reuse the mechanism for new endpoints |
| Voice stack (mic, VAD, STT/TTS routes, provider adapter, speech-signal computation, camera) | `hooks/useInterviewMicrophone.ts`, `useInterviewAudioPlayer.ts`, `useVoiceActivityDetection.ts`, `useInterviewCamera.ts`, `lib/speech/*`, `app/api/interview/stt|tts/route.ts` | **EF-in-code; preserve.** Whether it works end-to-end with a live provider key is **UNVERIFIED** (no key supplied). |
| Test suites | 16 interview/trainer/signal Python test files (`test_trainer_engine.py`, `test_trainer_session.py`, `test_role_intelligence.py`, `test_interview_prompt_injection.py`, …) and TS suites (`interviewRoomStateOwnership.test.ts`, `interviewTrainerSessionSecurity.test.ts`, …) | Must stay green |

### 3.5 Agent architecture reality (unchanged from Sprint 9 audit — re-confirmed)
`crew/manager.py` is a deterministic keyword router; `.kickoff(` still has **zero** call sites. Sprint 12 therefore adds **no CrewAI agents** and does not retrofit delegation.

## 4. Hardcoded / mock / disconnected inventory (consolidated)
| Item | Location | Replaced by (Sprint 12 day) |
|---|---|---|
| `DEMO_JOB_LISTINGS` + literal `matchScore` | `DemoJobs.ts` | Real search (D3) + computed match (D5) |
| localStorage saved/applications | `job-matcher/page.tsx` | Authenticated persistence (D6) |
| "Quick Apply" creates *Applied* record | `job-matcher/page.tsx` L129 | Outbound link + user-confirmed status (D6/D7) |
| 5 template questions ×2 flows | `page.tsx`, `setup/page.tsx` | Backend planner (D9/D10) |
| Hardcoded `role_intelligence` | both flows | `analyze_role` via backend (D9) |
| Hardcoded final report | `InterviewRoom.tsx` L226–290 | Server report from persisted answers (D13) |
| `MAX_QUESTIONS_PER_SESSION = 5` | `InterviewRoom.tsx` L22 | Session-owned `planned_question_count` (D9) |
| `artifact_generated` parser | `InterviewRoom.tsx` L166 | Dedicated answer endpoint response (D9/D13) |

## 5. Route inventory relevant to this sprint
Existing: `/api/agent/chat`, `/api/interview/session`, `/api/interview/stt`, `/api/interview/tts`, `/api/internal/jd-match`, `/api/internal/ats-score`. **No `/api/jobs/*` route exists.** (Full list: 15 routes under `app/api`, enumerated by `find`.)

## 6. Documentation-vs-code discrepancies recorded
1. Sprint 11 Job Search boundary ("no fabricated data") vs. shipped demo array (§1).
2. Sprint 10 docs describe the Room using streamed trainer artifacts; the parser cannot receive them (Defect F).
3. Sprint 9/10 docs say interview feedback is evaluated per active question; the engine evaluates the last list entry (Defect G).
4. Brief's "5/10/15" question counts vs. actual UI `3/5/8` (Issue A note).
5. Roadmap statuses for Sprints 10–11 stale (§1).

## 7. Audit limitations (honest)
- No provider credentials were supplied → **no live API call was made** to any job provider. Provider facts come from official documentation fetched during this audit and are labelled accordingly in doc 02.
- The application was **not run**; findings are from static reading of code. Line numbers are approximate to ±3 and must be re-confirmed on Day 1 / Day 8.
- Firestore rules, deployed environment variables, and the live Firebase project were not available.
- Whether the voice pipeline works against a live STT/TTS provider is unverified.

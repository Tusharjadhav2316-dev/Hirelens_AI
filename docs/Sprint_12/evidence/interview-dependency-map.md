# Interview Trainer Dependency Map & Entry-Point Audit (Sprint 12 — Day 08)

**Date:** 2026-12-15  
**Audited Commit:** `dc3acc8` (*main*)

---

## 1. End-to-End Dependency Map

```text
[Browser Pages & UI Entry Points]
 ├── /dashboard/interview-trainer  (frontend/app/dashboard/interview-trainer/page.tsx)
 │    ├── Components: InterviewTrainerHeader, PracticeModesRow, InterviewTypeGrid,
 │    │               RoleInput, InterviewSettingsCard, YourProgressCard, RecentSessionsList,
 │    │               StartInterviewBar
 │    ├── Calls (Setup): createTrainerSession() -> POST /api/interview/session
 │    └── Calls (List):  listTrainerSessions()  -> GET  /api/interview/session?limit=...
 │                       deleteTrainerSession() -> DELETE /api/interview/session?sessionId=...
 │
 ├── /dashboard/interview-trainer/setup  (frontend/app/dashboard/interview-trainer/setup/page.tsx)
 │    ├── Components: RoleInput, InterviewConfigForm, MediaConsentPanel, SetupPreviewCard
 │    ├── Reads (UNUSED): useResume() -> { resume }
 │    └── Calls (Setup): createTrainerSession() -> POST /api/interview/session
 │
 ├── /dashboard/interview-trainer/room  (frontend/app/dashboard/interview-trainer/room/page.tsx)
 │    ├── Calls (Mount): getTrainerSession(sessionId) -> GET /api/interview/session?sessionId=...
 │    └── Renders: <InterviewRoom /> (frontend/components/interview-trainer/InterviewRoom.tsx)
 │         ├── Voice/Vision Hooks: useInterviewMicrophone, useInterviewAudioPlayer, useInterviewCamera
 │         ├── Signal Calculators: computeSpeechSignals, computeVisualSignals
 │         ├── Submits Answer: POST /api/agent/chat  <--- [Defect F: expects event.event === "artifact_generated"]
 │         │                                          <--- [Defect H: sends speech_signals / visual_signals]
 │         │                                          <--- [Defect J: sends client session snapshot]
 │         ├── Persists Turn:  patchSessionTurn()  -> PATCH /api/interview/session (action="append_turn")
 │         ├── Status Changes: updateSessionStatus() -> PATCH /api/interview/session (action="update_status")
 │         └── Ends Session:   saveSessionReport() -> PATCH /api/interview/session (action="save_report")
 │                             [Issue B: report constructed from hardcoded literals in browser]
 │
 └── /dashboard/agent  (frontend/app/dashboard/agent/page.tsx)  [SEPARATE LEGACY FLOW]
      ├── Triggered by: QuickAction -> ArtifactCanvas -> InterviewSetup.tsx (count=3|5|10 dropped at L70-74)
      └── Calls: POST /api/agent/chat with legacy `interview_session` (Route 4a/4b, NOT Trainer Room)

[Next.js API Routes (Firebase Admin Auth Verified)]
 ├── frontend/app/api/interview/session/route.ts
 │    ├── GET    -> Firestore users/{uid}/interviewTrainerSessions/{sessionId} (single or list)
 │    ├── POST   -> Creates InterviewTrainerSession doc with server session_id & status="setup"
 │    ├── PATCH  -> append_turn | update_status | save_report (rejects audio/video fields)
 │    └── DELETE -> Deletes session doc owned by uid
 ├── frontend/app/api/interview/stt/route.ts  -> SpeechProviderAdapter (SarvamSpeechProvider / NullSpeechProvider)
 ├── frontend/app/api/interview/tts/route.ts  -> SpeechProviderAdapter (SarvamSpeechProvider / NullSpeechProvider)
 └── frontend/app/api/agent/chat/route.ts     -> Mints Internal HS256 JWT -> streams POST {AGENT_SERVICE_URL}/chat

[Python FastAPI Microservice (agent-service/)]
 ├── agent-service/main.py  (/chat)
 │    ├── Parses: schemas/events.py :: ChatRequest  [Defect H: omits speech_signals & visual_signals]
 │    └── Calls:  crew/manager.py :: process_manager_request_async(...)
 │
 ├── agent-service/crew/manager.py
 │    ├── Route 4t (`trainer_session is not None`):
 │    │    ├── Branch 4t-1 (answer): interview_manager.process_trainer_answer(session, answer, resume_text, job_description)
 │    │    ├── Branch 4t-2 (start):  interview_manager.present_trainer_question(session, resume_text, job_description)
 │    │    └── Emits via EventBus: {"type": "artifact", "artifact": a_item}  [Defect F / Defect I]
 │    └── Route 4a / 4b (`interview_session` legacy text mock interview)
 │
 ├── agent-service/crew/interview_manager.py
 │    ├── Trainer path: _evaluate_trainer_answer -> _decide_trainer_action -> present_trainer_question
 │    │                 -> process_trainer_answer -> offer_retry -> pause_session / resume_session
 │    │                 -> complete_trainer_session (currently UNCALLED from Room or API)
 │    │                 [Defect G: reads session.questions_asked[-1] in L248,516,543,675,707]
 │    │                 [Defect K: calls evaluate_interview_answer._run without JD/mode/difficulty]
 │    └── Legacy path:  start_session / present_question / process_answer / complete_session
 │
 ├── agent-service/tools/interview_tools.py
 │    ├── prepare_interview_questions  (UNCALLED in Trainer setup; max count capped at 10 [NEW-1]; no aptitude)
 │    ├── evaluate_interview_answer    (generic 1-prompt rubric; no JD or mode)
 │    ├── generate_follow_up_question  (accepts resume, JD, session_memory)
 │    ├── generate_interview_report    (unused by Room due to Issue B)
 │    └── analyze_role                 (0 runtime call sites anywhere in repo [Issue E])
 │
 └── Schemas (Python <-> TypeScript)
      ├── agent-service/schemas/trainer_session.py  <-> frontend/types/agent.ts (InterviewTrainerSession)
      ├── agent-service/schemas/interview_session.py <-> InterviewSessionState
      ├── agent-service/schemas/role_intelligence.py <-> RoleIntelligenceData
      ├── agent-service/schemas/speech_signals.py    (unused by ChatRequest)
      ├── agent-service/schemas/visual_signals.py    (unused by ChatRequest)
      ├── agent-service/schemas/interview_feedback.py
      ├── agent-service/schemas/interview_report.py  <-> InterviewReportArtifactData / TrainerInterviewReportArtifactData
      └── agent-service/schemas/events.py            <-> frontend/lib/agentStreamClient.ts (9 canonical NDJSON events)
```

---

## 2. Entry-Point Inventory & Canonical Session Creation Target

Search across `frontend/app`, `frontend/components`, and `frontend/lib` for `createTrainerSession`, `onStartInterview`, and `/dashboard/interview-trainer` links confirmed:

| Entry Point | File | Current Mechanism | Recommendation for Days 9–13 |
|---|---|---|---|
| **1. Landing Quick-Start** | `frontend/app/dashboard/interview-trainer/page.tsx` | Calls `createTrainerSession(...)` directly with 5 client templates + synthetic `role_intelligence` | **Retain as primary landing; delegate creation** to shared canonical `createInterviewSession` helper calling server session-start endpoint |
| **2. Dedicated Setup Page** | `frontend/app/dashboard/interview-trainer/setup/page.tsx` | Divergent form calling `createTrainerSession(...)` directly with fixed 5 templates + fake 400ms preview | **Merge/consolidate on Day 13** into one canonical setup + `createInterviewSession` client call site (eliminating duplicate template/preview logic) |
| **3. Recent Sessions Resume** | `frontend/components/interview-trainer/RecentSessionsList.tsx:128` | Links `/dashboard/interview-trainer/room?sessionId=...` | Retain (read/resume existing server session) |
| **4. Nav / Dashboard Links** | `CareerJourney.tsx`, `RecommendedCard.tsx`, `AuthHeader.tsx`, `dashboard/page.tsx` | Navigation links to `/dashboard/interview-trainer` | Unchanged |
| **5. Agent Workspace Chat Mock** | `frontend/app/dashboard/agent/page.tsx:70-74` + `InterviewSetup.tsx` | Sends natural-language chat prompt into legacy Route 4a (`interview_session`), not `/dashboard/interview-trainer` | Keep isolated as conversational Agent-pane preview or add link to Trainer; note `count` drop as low-severity Defect `NEW-3` |

**Canonical `createInterviewSession` Decision:**  
All Interview Trainer creation paths MUST route through a single client helper (`createInterviewSession` in `frontend/lib/interviewTrainerSessionService.ts` calling the dedicated server session creation endpoint) backed by server-side `analyze_role` + server question initialization (`prepare_interview_questions` / aptitude engine), never browser-generated template arrays.

---

## 3. Existing Tests Encoding Current Defective / Mismatched Behaviour (AC-B4)

The following existing tests encode assumptions that conflict with the target Workstream B architecture or pass only because of narrow fixtures:

| Test File | Line(s) / Test Case | Defective / Mismatched Behaviour Encoded or Masked | Required Action (Days 9–13) |
|---|---|---|---|
| `agent-service/tests/test_trainer_engine.py` | `coaching_session` (L40-61), `mock_session` (L64-85) | Pre-populates `questions_asked` with **only 1 item** (`id="1"`), so `questions_asked[-1]` accidentally equals `questions_asked[question_index]`. Masks **Defect G** whenever multiple questions are pre-loaded. Also calls `process_trainer_answer` directly with `speech_signals`, masking **Defect H**. | Add failing -> passing tests with multi-question pre-populated lists (`len=5`, `question_index=0..4`) and verify via `/chat` `ChatRequest`. |
| `agent-service/tests/test_interview_tools.py` | `test_prepare_interview_questions_structure_and_bounds` (L21-33) | Explicitly asserts `assert len(data["questions"]) <= 10` when `count=15` is passed (`NEW-1`), conflicting with `MAX_QUESTIONS_PER_SESSION = 15`. | Align max question count contract (`10` vs `15`) and update tool + test consistently. |
| `agent-service/tests/test_interview_session.py` | `test_max_questions_session_completion` (L99-156) | Tests global `MAX_QUESTIONS_PER_SESSION = 15` completion ceiling rather than configurable `planned_question_count` (`3`, `5`, `8`, `10`, `15`). | Preserve global safety ceiling test; add planned-count tests on `InterviewTrainerSession`. |
| `frontend/tests/interviewRoomStateOwnership.test.ts` | Inline mocks (L16-88) | Asserts state transitions against inline local mock variables rather than real `InterviewRoom.tsx` stream parsing or `/api/interview/chat` contract, allowing **Defect F** (`artifact_generated`) & **Issue B** (literal report) to pass undetected. | Add parser/contract tests against real stream event consumer (`type === "artifact"`). |
| `frontend/tests/sessionLifecycleBugfix.test.ts` | Inline mocks (L23-138) | Simulates `/api/interview/session` envelopes with hardcoded mock objects; never tests `planned_question_count`, `time_per_question_seconds`, or server-authoritative turn persistence. | Extend with planned count, `interview_mode`, and JD persistence assertions. |
| `frontend/tests/interviewSetup.test.ts` | `InterviewConfig` & direct call (L11-40) | Asserts legacy `InterviewSetup` counts `[3, 5, 10]` and calls `InterviewSetup(...)` directly without React render context (fails on `useState`). | Fix React rendering harness and isolate legacy Agent-pane setup vs consolidated Trainer setup. |
| `frontend/tests/interviewFeedbackCard.test.ts` & `interviewQuestionCard.test.ts` | Direct function calls (L28) | Call `InterviewFeedbackCard({ data })` / `InterviewQuestionCard({ data })` directly instead of via React rendering, currently failing baseline runs with `Invalid hook call` (`useState` on `null`). | Fix test harness (`react-dom/server` `renderToStaticMarkup` or React test renderer) during Workstream B test stabilization. |

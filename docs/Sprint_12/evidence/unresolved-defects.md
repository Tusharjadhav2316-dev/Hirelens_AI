# Unresolved Defects, Blocked Items & Environment Notes (Sprint 12 Close-Out)

**Date:** 2026-12-15  
**Blocker Defects Open:** `0` (`AC-B37` satisfied)

## 1. Explicitly BLOCKED Items (Missing Credentials / External Dependencies)

| ID | Area | Reason | Impact & Honest Mitigation |
|---|---|---|---|
| **BLK-01 (`AC-B39`)** | Live Voice STT & TTS (`SarvamSpeechProvider`) | `SPEECH_PROVIDER_API_KEY` is absent in `frontend/.env.local`. | Live Sarvam audio transcription/synthesis cannot run against upstream APIs in this environment. Code paths, auth gates (`401`), payload bounds (`15 MB` / `2000 chars`), `NullSpeechProvider`, `computeSpeechSignals`, and typed interview flows are verified cleanly (`interviewSttRoute.test.ts`, `interviewTtsRoute.test.ts`, `interviewDay14AcceptanceMatrix.test.ts`). Voice live QA remains **BLOCKED** until `SPEECH_PROVIDER_API_KEY` is provisioned. |
| **BLK-02** | Owner Live Browser QA (Workstream B) & Deployment Sign-Off | Interactive Chrome UI walkthrough across Firebase live auth/Firestore + production deployment are user-gated acceptance steps (`Day_14.md` §12, Doc `09`). | Automated server integration tests, Next.js build (`35/35`), React SSR markup checks, and bundle scans passed cleanly; manual Chrome & deployment verification await owner sign-off. |

## 2. Pre-Existing Non-Blocking Issues (Out of Scope / Baseline Confirmed)

| ID | Severity | Location | Description & Status |
|---|---|---|---|
| **PRE-01 (`TEST-BASE-01..03`)** | Low (Test Harness) | `frontend/tests/interviewFeedbackCard.test.ts`, `interviewQuestionCard.test.ts`, `interviewSetup.test.ts` | Pre-existing Sprint 9 test scripts call React function components directly outside a React render dispatcher (`TypeError: Cannot read properties of null (reading 'useState')`), documented identically on Day 08 (`evidence/interview-baseline-test-report.md` at `dc3acc8`). Component runtime behavior compiles cleanly and renders safely inside React/Next.js. |
| **PRE-02 (`NEW-2`)** | Medium (Out of Scope per `Day_13.md` §15) | `frontend/components/interview-trainer/YourProgressCard.tsx`, `RecentSessionsList.tsx` | Audited on Day 08 (`dc3acc8`): still reads legacy `session.final_report?.score` / baseline `77%` trend card. `Day_13.md` §15 explicitly marked *"cross-session progress analytics (the landing page 'Your Progress' panel is not changed here)"* out of scope for Sprint 12; tracked for Sprint 13 cleanup. |
| **PRE-03 (`ENV-01`)** | Low (Local Windows/OneDrive) | `frontend/` Turbopack builds | Default `next build` (Turbopack) hits `os error 80` NTFS junction failure under Windows OneDrive folders; `.\node_modules\.bin\next.cmd build --webpack` succeeds consistently (`35/35` routes). Also `agent-service` `pytest` requires running unsandboxed on Windows due to CrewAI writing `C:\Users\vishal\AppData\Local\crewai\credentials\secret.key`. |
| **PRE-04 (`LINT-01`)** | Low (Pre-existing Types & Warnings) | `frontend/types/agent.ts` (`16` pre-existing `no-explicit-any` errors in legacy interfaces), `InterviewRoom.tsx` / `page.tsx` (`hook-deps` warnings) | Zero ESLint errors introduced by Sprint 12 runtime or test code; legacy `types/agent.ts` `any` cleanup deferred so existing contracts remain untouched. |

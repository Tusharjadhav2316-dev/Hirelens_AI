# Day 10 — Interview Trainer

## Objective
Rework `/dashboard/interview-trainer` to match PDF page 3: 3 mode cards + "Why Practice with AI?" rail, 5 selectable interview-type cards, Settings + Focus Areas row, full-width Start bar, and a Recent Sessions + Progress bottom row — preserving all Sprint 10 voice/camera/session functionality untouched (that is production application logic, explicitly out of this UI sprint's scope).

## Reference
PDF page: **3** · Route: `/dashboard/interview-trainer` (landing); `/setup` and `/room` are the existing flow's other two routes, in scope for token/primitive alignment only (no reference image covers them specifically).

## Current Repository State
`app/dashboard/interview-trainer/page.tsx` (279 lines) plus `setup/page.tsx` and `room/page.tsx`, backed by a substantial Sprint 10 component set (`CameraPreview`, `InterviewConfigForm`, `InterviewProgressPanel`, `InterviewRoom`, `MediaConsentPanel`, `MicrophoneControl`, `RoleInput`, `VoiceOutputControl`) and real session persistence (`interviewTrainerSessionService.ts`). Classification **C (structural rework)** for the landing page; the setup/room pages are functionally complete Sprint 10 deliverables and get styling alignment only.

## Target UI
Header: violet people `IconTile`, "Interview Trainer", subtitle, outlined "View Practice History" (clock icon). Row: **Mock Interview** / **Practice by Topic** / **Get Feedback** cards (icon, body, CTA) + **Why Practice with AI?** rail (5 `InsightRow`s). **Choose Interview Type** section: 5 selectable cards (Technical/HR/Aptitude/Company Specific/Custom) with a selected-state border+check-badge treatment. **Interview Settings** (Difficulty/Count/Time selects) + **Focus Areas** (removable chips) side by side. Full-width gradient "▶ Start Interview →" bar. Bottom row: **Recent Practice Sessions** (real data from `interviewTrainerSessionService`) + **Your Progress** (`ScoreRing` + `MetricBar`s, real data if the service provides per-category aggregates — verify) + Pro Tip row.

## Current vs Target Difference
- Current: **verify current landing page structure** — 279 lines suggests real content already (mode selection, config); determine actual overlap with the reference before assuming a full rebuild.
- Current: reference shows 5 interview-type cards (Technical/HR/Aptitude/Company Specific/Custom); confirmed Sprint 10 types are hr/behavioral/technical/mixed/role_specific (per `02_Architecture.md`'s Sprint 9/10 documentation). **These vocabularies don't match exactly** — "Aptitude" and "Company Specific" are not confirmed backend-supported interview types. **Do not silently add new interview-type backend support this sprint** (would violate the "no unnecessary architectural changes" rule); map the reference's 5 visual cards onto the actual supported set, and where a reference type has no backend equivalent (Aptitude, Company Specific), either render it as coming-soon or map it to the nearest real type ("Custom" → role-specific with free-text topics, which the engine already supports via `analyze_role`). **Log this mapping explicitly rather than guessing silently.**
- Current: "Your Progress" real per-category score aggregation — **verify** whether `interviewTrainerSessionService`/trainer reports expose this; if not, render an honest partial/empty state rather than fabricating 78/82/70/75.

## Layout Specification
Row 1: `grid-cols-1 lg:grid-cols-[1fr_1fr_1fr_320px]` (3 mode cards + rail). Type cards: `grid-cols-2 lg:grid-cols-5`. Settings/Focus: `grid-cols-1 lg:grid-cols-2`. Bottom: `grid-cols-1 lg:grid-cols-2`.

## Component Specification
Selectable type card: reuses `Card` + `IconTile` + selected-state (border colour + check badge, similar treatment to Day 01's Sidebar active-item pattern). Settings uses Radix `Select` (new primitive from Day 01). Focus Area chips use `Tag` with `variant="removable"`.

## Typography / Colors / Spacing / Cards / Buttons / Icons
Per `08_Design_System_Extraction.md`.

## Images / Assets
None new.

## Responsive Behavior
- **Desktop:** as designed.
- **Tablet:** mode-card row 2 columns + rail below; type cards 3 columns wrapping; settings/focus stack.
- **Mobile:** everything single column; type cards remain a 2-column grid (small enough to stay legible) rather than 1, to avoid an excessively tall page; Start bar remains full-width and prominent.

## Existing Functionality To Preserve
**All Sprint 10 functionality is preserved without exception:** mode selection → setup flow, difficulty/count/time configuration, focus-area selection, session start (leading into `/setup` and `/room`), Recent Sessions linking to real reports, Progress data (if real), voice/camera consent and capture in `/setup`/`/room` (untouched — those pages get styling alignment only, per the master plan's "structural rework" classification, not a functional rebuild).

## Files To Inspect
`app/dashboard/interview-trainer/page.tsx` (full), `setup/page.tsx`, `room/page.tsx`, `components/interview-trainer/*.tsx` (all 8), `lib/interviewTrainerSessionService.ts`, `agent-service` interview-type enum (`crew/interview_manager.py`/`tools/interview_tools.py` — read-only, to confirm the real supported type vocabulary before mapping the 5 reference cards).

## Files To Modify
`app/dashboard/interview-trainer/page.tsx` (primary), `setup/page.tsx` and `room/page.tsx` (token/primitive alignment only — colours, spacing, card styling; **no changes to voice/camera/session logic**).

## Files To Create
`components/interview-trainer/InterviewTypeCard.tsx`, `components/interview-trainer/ModeCard.tsx` (or reuse `ActionCard` if the fit is close enough — prefer reuse), `components/interview-trainer/RecentSessionsList.tsx`, `components/interview-trainer/ProgressSummary.tsx`.

## Files That Must NOT Be Changed
`lib/interviewTrainerSessionService.ts` internals, `agent-service/**`, `components/interview-trainer/{CameraPreview,MicrophoneControl,VoiceOutputControl,MediaConsentPanel}.tsx` **behaviourally** (styling touch-ups only, with extreme care — these are the Sprint 10 media-permission components; any regression here is a privacy/functionality risk, not just a visual one).

## Implementation Steps
1. Inspect the current landing page and the real supported interview-type vocabulary before planning the type-card mapping.
2. Build `InterviewTypeCard`, reuse or build `ModeCard`, `RecentSessionsList`, `ProgressSummary`.
3. Rework the landing page: mode row, type-card row (with the documented, non-fabricated type mapping), settings/focus row, Start bar, bottom row with real session/progress data or honest empty states.
4. Apply token/primitive styling to `/setup` and `/room` **without altering their media/session logic** — this is a restyle pass, verified by re-running Sprint 10's existing interview-trainer functional flow afterward.

## Antigravity Execution Instructions
Standard 20-step protocol. STEP 4 is critical: fully understand the Sprint 10 voice/camera/session architecture (read `10_CrewAI_Guide.md`/`02_Architecture.md`'s Sprint 10 section) before touching `/setup` or `/room`, since these carry real microphone/camera permission logic that must not regress. STEP 14 functional QA must include starting an actual mock interview session through to at least the first question, exercising mic/camera consent, to confirm zero regression — not just visiting the pages statically.

## Live Server Verification
Phase 1 at `/dashboard/interview-trainer`, then through `/setup` into `/room` for at least one real session start.

## Visual Comparison Checklist
Full 20-point Phase 2 against PDF page 3 for the landing page; `/setup` and `/room` checked for internal consistency with the new design tokens (no reference image exists for them).

## Functional QA
Mode selection, type-card selection (including the documented mapping for Aptitude/Company Specific), settings/focus configuration, Start Interview → real navigation into setup, mic/camera consent flow, session actually starting, Recent Sessions linking to real reports, Progress rendering real or honestly-empty data.

## Accessibility QA
Type cards are a real radiogroup (one selectable at a time, arrow-key navigable); consent controls (mic/camera) retain or improve their existing accessible labelling — this is safety-relevant, not cosmetic, given permission implications.

## Regression Tests
Full Phase 6, plus Sprint 9/10's own interview test suites (session lifecycle, anti-fabrication, streaming sequence) — all must remain green, confirming the styling pass didn't touch logic.

## Failure Cases
If the interview-type mapping is unclear or would require backend changes to support "Aptitude"/"Company Specific" properly, do not add backend support this sprint — render those cards with a "coming soon" sub-label rather than silently mapping them to something misleading.

## Rollback Plan
Revert the landing page and the styling-only diffs on `/setup`/`/room`; because media/session logic was untouched, a rollback here carries no functional risk beyond visual reversion.

## Definition Of Done
Landing page matches PDF page 3 per the 20-point checklist with the type-vocabulary mapping explicitly documented; `/setup` and `/room` restyled with zero functional regression, verified by completing an actual session start; full regression suite (including Sprint 9/10 interview suites) green.

# Day 12 — Career Coach (Design System Alignment)

## Objective
Bring `/dashboard/career-coach` into visual consistency with the design system from Days 01–10. **No reference PDF page exists for this route.** Alignment-only scope — no restructuring, no new sections, no changes to the streaming chat logic.

## Reference
PDF page: **none**. Same owner-confirmation note as Day 11: request a real design if one exists before implementation; otherwise proceed under this alignment-only scope.

## Current Repository State
`app/dashboard/career-coach/page.tsx` exists (line count to be confirmed at implementation time) and, per prior sprint documentation, implements a **standalone streaming chat** experience (Sprint 6 origin, distinct from the AI Career Agent's multi-artifact workspace) via `/api/career-coach`. **Verify current structure fully before any change.**

## Target UI
Not a new visual target. Apply the same header/card/button/typography/token treatment as every other authenticated page: `PageHeader` at the top (teal/cyan `IconTile` per the inferred feature-colour mapping in `08_Design_System_Extraction.md`), restyled message bubbles consistent with the AI Career Agent's Day 06 bubble treatment (same visual language, since both are chat interfaces — this is a case where cross-page consistency is itself the "requirement," even without a PDF page), restyled composer.

## Current vs Target Difference
Token/visual only: bubble styling, header, composer, icon set. Streaming mechanism, message history, and every backend call are untouched.

## Layout Specification
Unchanged from current implementation.

## Component Specification
`PageHeader`, `IconTile`, `MonogramAvatar` (for user bubble), restyled bubble containers matching Day 06's visual language for consistency between the app's two chat surfaces, `ScriptAccent` if a page-header-style top section exists.

## Typography / Colors / Spacing / Cards / Buttons / Icons
Day 01 tokens exactly; teal/cyan feature accent for this page's icon tile (inferred — not shown in the reference, since Career Coach has no reference page; flagged as an inferred choice, not a confirmed one).

## Images / Assets
None new.

## Responsive Behavior
Preserve current responsive behaviour exactly.

## Existing Functionality To Preserve
**Everything** — streaming response rendering, message history, any existing guardrail/safety UI (e.g. redirect-to-career-topics messaging), send/composer behaviour, scroll-to-latest.

## Files To Inspect
`app/dashboard/career-coach/page.tsx` (full), any supporting components under a `career-coach/` directory if one exists, `/api/career-coach/route.ts` (read-only).

## Files To Modify
`app/dashboard/career-coach/page.tsx` — presentation only.

## Files To Create
None expected.

## Files That Must NOT Be Changed
`/api/career-coach/route.ts`, any streaming-client logic specific to this page.

## Implementation Steps
1. Inspect the full current page and its streaming mechanism before any change.
2. Apply `PageHeader` and token-based restyle to the header region.
3. Restyle message bubbles to match the visual language established for the AI Career Agent on Day 06 (same look, different backend — this is intentional consistency, not scope creep, since both are "chat with AI" surfaces).
4. Restyle the composer.

## Antigravity Execution Instructions
Standard 20-step protocol, adapted as in Day 11 (no PDF reference; compare for stylistic consistency with the rest of the app, specifically with Day 06's chat styling). STEP 14 functional QA must include sending a real message and confirming the streamed response still renders correctly, token by token if that's the current behaviour.

## Live Server Verification
Phase 1 at `/dashboard/career-coach`, with a real message sent and a real streamed response observed.

## Visual Comparison Checklist
Adapted checklist per Day 11 — internal consistency with Day 06's chat bubble/composer styling, not a PDF comparison.

## Functional QA
Send a message, receive a streamed response, confirm any existing safety/guardrail behaviour (e.g. off-topic redirection) still displays correctly, confirm scroll behaviour.

## Accessibility QA
Chat region remains/becomes a live region for streamed content; message bubbles distinguishable by more than colour (sender label or position, already likely present — preserve it).

## Regression Tests
Full Phase 6, plus any existing career-coach-specific safety test suite (`careerCoachSafety` or similarly named, per prior sprint documentation) — must remain green.

## Failure Cases
If restyling the bubble container accidentally affects how streamed text chunks are appended (e.g. a layout that causes reflow/jank), fix the CSS, not the streaming logic.

## Rollback Plan
Revert `app/dashboard/career-coach/page.tsx` to its pre-Day-12 version.

## Definition Of Done
Page visually consistent with the design system and with the Day 06 chat styling specifically; streaming chat functionality and any safety behaviour verified fully intact; full regression suite (including the career-coach safety suite) green; owner asked whether a real reference design exists.

# Day 11 — Cover Letters (Design System Alignment)

## Objective
Bring `/dashboard/cover-letter` into visual consistency with the finalized design system (tokens, typography, cards, buttons, icon tiles from Day 01) established across Days 01–10. **No reference PDF page exists for this route.** Scope is strictly alignment — no new sections, no restructuring, no invented layout.

## Reference
PDF page: **none**. This day exists because the page is live and sidebar-linked, and will look visually inconsistent beside the newly-restyled pages once Day 01 lands. **Action for the product owner:** if a finalized design for this page exists but was not included in the supplied PDF, request it and re-scope this day before implementation; otherwise proceed under the alignment-only scope defined here.

## Current Repository State
`app/dashboard/cover-letter/page.tsx` (412 lines) — a substantial, presumably functional page (generation, editing, and/or export of cover letters, likely calling `/api/cover-letter`). **Verify its exact current structure and every functional path before touching anything.**

## Target UI
**Not a new visual target.** The page keeps its current information architecture and content structure. Apply: Day 01's `PageHeader` pattern (icon tile + H1 + subtitle + script accent, matching every other authenticated page) at the top if the page doesn't already have an equivalent header; swap any hardcoded colours/radii for the new brand/semantic tokens; replace any bespoke button/card markup with `ui/button.tsx`/`ui/card.tsx`; use `IconTile`, `Tag`, `InsightRow`, `EmptyState`, `LoadingState` wherever the existing page already has an equivalent concept (e.g. an existing "tips" list becomes `InsightRow`s; an existing loading spinner becomes `LoadingState`).

## Current vs Target Difference
Purely token/primitive-level: colours, radii, shadows, spacing, typography scale, icon set — not layout, not content, not features.

## Layout Specification
**Unchanged from current implementation.** Confirm the current grid/column structure and preserve it exactly.

## Component Specification
Swap-in only: `PageHeader`, `IconTile`, `Tag`, `InsightRow`, `EmptyState`, `LoadingState`, `ScriptAccent`, restyled `ui/button.tsx`/`card.tsx` (already restyled globally by Day 01 — this page inherits automatically wherever it already uses these primitives; work here is only for anywhere it uses **hardcoded** styles instead).

## Typography / Colors / Spacing / Cards / Buttons / Icons
Apply the Day 01 token values exactly; no new values introduced for this page specifically.

## Images / Assets
None new.

## Responsive Behavior
**Preserve exactly whatever responsive behaviour currently exists.** Do not introduce a new breakpoint strategy for this page.

## Existing Functionality To Preserve
**Everything** — cover letter generation, editing, tone/style options if present, export/download, any preview functionality, any existing AI-suggestion integration. This day must not touch any handler, API call, or state logic.

## Files To Inspect
`app/dashboard/cover-letter/page.tsx` (full, 412 lines), any `components/cover-letter/*` if such a directory exists (verify), `/api/cover-letter` (read-only, to confirm the contract is unaffected).

## Files To Modify
`app/dashboard/cover-letter/page.tsx` — presentation-only edits.

## Files To Create
None expected.

## Files That Must NOT Be Changed
`/api/cover-letter/route.ts`, any cover-letter generation/service logic, `contexts/ResumeContext.tsx`.

## Implementation Steps
1. Inspect the full current page and enumerate every functional path (generate, edit, export, etc.) before any change.
2. Identify every hardcoded colour/radius/shadow/spacing value and replace with the Day 01 token equivalents.
3. Replace bespoke markup with existing shared primitives **only where a clean, risk-free swap exists** — if a swap would require restructuring behaviour, skip it and note it for a future day with an actual reference.
4. Add a `PageHeader` at the top if none equivalent exists, using this page's real title/subtitle copy (not invented copy).

## Antigravity Execution Instructions
Standard 20-step protocol, adapted: STEP 3 has no reference image to review — instead re-read this day's Objective and the alignment-only scope. STEP 5 "implement according to the approved reference" becomes "apply the design-system tokens and shared primitives without changing structure or content." STEP 11 "compare live implementation with reference" becomes "compare the page against Days 01–10's already-shipped pages for stylistic consistency" (font, colour, spacing, card treatment should all match). STEP 14 functional QA must exercise every real feature on this page end-to-end.

## Live Server Verification
Phase 1 at `/dashboard/cover-letter`; comparison target is stylistic consistency with the rest of the app, not a PDF page.

## Visual Comparison Checklist
Adapted 20-point checklist: confirm typography, colour, spacing, radius, shadow, icon sizing, and button styling all match the Day 01 system as applied elsewhere — layout/width/positioning/sizing points are checked for **internal consistency and no regression**, not against a new target, since the layout itself is unchanged.

## Functional QA
Every real feature (generation, editing, export, etc.) exercised and confirmed working identically to before.

## Accessibility QA
No regression from current state; opportunistically improve (labels, focus rings, contrast) wherever a primitive swap naturally does so, without expanding scope.

## Regression Tests
Full Phase 6.

## Failure Cases
If a hardcoded style is load-bearing for a functional state (e.g. a colour that also signals validation error), ensure the token replacement preserves that signal, not just the colour.

## Rollback Plan
Revert `app/dashboard/cover-letter/page.tsx` to its pre-Day-11 version.

## Definition Of Done
Page is visually consistent with the Day 01 design system; zero structural or functional change; all existing functionality verified intact; full regression suite green; product owner has been asked whether a real reference design exists for this page.

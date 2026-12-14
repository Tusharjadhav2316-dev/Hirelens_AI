# Day 14 — Profile Settings (Design System Alignment)

## Objective
Bring `/dashboard/settings` into visual consistency with the design system from Days 01–10, and **add it to the Sidebar** (already planned in Day 01 — this day verifies that wiring lands correctly end-to-end). **No reference PDF page exists for this route** beyond its appearing as the 10th sidebar item.

## Reference
PDF page: **none** for the page content itself; the sidebar item "Profile Settings" appears on every authenticated artboard, confirming the route belongs in the nav (already added Day 01). Same owner-confirmation note as Days 11–13 regarding the page's own content design.

## Current Repository State
`app/dashboard/settings/page.tsx` (279 lines) — exists, substantial, **not currently linked from the Sidebar** (`02_Repository_Audit.md` confirmed 9 sidebar items, no Settings entry, despite the route existing). Likely covers profile fields, theme preference, and possibly account/security settings. **Verify exact current structure.**

## Target UI
Not a new visual target for content. Apply `PageHeader`, restyle form sections with the Day 01 form-field treatment (consistent with Day 07's Personal Information form styling — reuse the same input/label patterns for cross-page consistency), restyle any theme-toggle control to sit naturally within the new design language (it already exists via `ThemeToggle.tsx` — restyle, don't replace), add `EmptyState`/`LoadingState` if applicable to any async section.

## Current vs Target Difference
Token/visual only, plus the confirmed navigation fix: this page becomes reachable from the Sidebar (already wired on Day 01 — this day is where its actual content is verified to render correctly once real users can reach it via the nav for the first time).

## Layout Specification
Unchanged from current implementation.

## Component Specification
`PageHeader`, form-field styling consistent with Day 07, `ThemeToggle` (existing, restyled), `EmptyState`/`LoadingState` as applicable.

## Typography / Colors / Spacing / Cards / Buttons / Icons
Day 01 tokens exactly.

## Images / Assets
User avatar upload/display, if present, uses `MonogramAvatar` as the fallback (consistent with the Sidebar's own user block).

## Responsive Behavior
Preserve current responsive behaviour exactly.

## Existing Functionality To Preserve
**Everything** — profile field editing/saving, theme preference toggling and persistence, any password/security section, any account-deletion or data-export control if present.

## Files To Inspect
`app/dashboard/settings/page.tsx` (full), `components/ThemeToggle.tsx`, `lib/profileService.ts` (read-only, confirm exact field set — also relevant to resolving C-03's user-subtitle question from Day 01).

## Files To Modify
`app/dashboard/settings/page.tsx` — presentation only.

## Files To Create
None expected.

## Files That Must NOT Be Changed
`lib/profileService.ts`, `contexts/AuthContext.tsx`, `ThemeProvider.tsx` (its logic — `ThemeToggle.tsx`'s presentation may be restyled).

## Implementation Steps
1. Inspect the full current page and `profileService.ts`'s real field set.
2. Apply `PageHeader`.
3. Restyle form sections consistent with Day 07's form treatment.
4. Restyle `ThemeToggle` to match the new design language without altering its logic.
5. **Confirm the Day 01 Sidebar link to this route works correctly** and that arriving via the Sidebar (rather than a direct URL, which is presumably how it was reached before) renders identically.

## Antigravity Execution Instructions
Standard 20-step protocol, adapted as in Days 11–13 (no PDF reference for page content; consistency target is the rest of the app's form styling, specifically Day 07). STEP 14 functional QA must include: editing and saving a profile field, toggling theme and confirming persistence, and — specifically for this day — **navigating to the page via the new Sidebar entry** and confirming correct render (this is the first day this route has ever been reachable from primary navigation).

## Live Server Verification
Phase 1 at `/dashboard/settings`, reached **via the Sidebar link**, not a direct URL, to specifically verify Day 01's navigation addition.

## Visual Comparison Checklist
Adapted per Days 11–13 — consistency with Day 07's form styling and the overall design system.

## Functional QA
Profile field editing/saving, theme toggle + persistence across reload, any security/account controls present, Sidebar link navigation.

## Accessibility QA
All form fields labelled; theme toggle has an accessible name reflecting its current state; any destructive action (e.g. account deletion, if present) requires confirmation.

## Regression Tests
Full Phase 6, with specific attention to the Sidebar change from Day 01 now being exercised for the first time by an actual page visit — confirm no other Sidebar item was affected by adding this one.

## Failure Cases
If the page was never designed to be reached via in-app navigation (e.g. it assumes some state only present when reached another way), fix that assumption so it works correctly from the Sidebar — this is a genuine, small, justified fix, not scope creep, since making the existing route reachable is the explicit reference requirement.

## Rollback Plan
Revert `app/dashboard/settings/page.tsx` to its pre-Day-14 version; if the Day 01 Sidebar entry needs to be reverted too (unlikely, since it's additive), coordinate with Day 01's rollback plan.

## Definition Of Done
Page visually consistent with the design system and Day 07's form styling; fully reachable and correctly rendering via the new Sidebar entry; all existing profile/theme/security functionality verified intact; full regression suite green; owner asked whether a real reference design exists for this page's content.

# Day 13 — Resume History (Design System Alignment)

## Objective
Bring `/dashboard/history` into visual consistency with the design system from Days 01–10. **No reference PDF page exists for this route.** Alignment-only scope.

## Reference
PDF page: **none**. Same owner-confirmation note as Days 11–12.

## Current Repository State
`app/dashboard/history/page.tsx` (185 lines) — backed by the real `lib/historyService.ts`, almost certainly rendering a list of past resume analyses/versions with scores and timestamps (the same real data source used by Day 05's "Recent Resumes" list). **Verify exact current structure.**

## Target UI
Not a new visual target. Apply `PageHeader` (slate/neutral `IconTile` per the inferred feature mapping), restyle each history row using the `ListRow` component built on Day 05 (same component, since Recent Resumes on the Dashboard is conceptually this same data at a glance — reusing `ListRow` here is a genuine, justified consistency win, not scope creep), restyle any score badges with the Day 01 semantic colour tokens, add `EmptyState`/`LoadingState` if not already present.

## Current vs Target Difference
Token/visual only, plus the specific opportunity to consolidate onto `ListRow` (built Day 05) for consistency between this page and the Dashboard's Recent Resumes section.

## Layout Specification
Unchanged from current implementation.

## Component Specification
`PageHeader`, `ListRow` (reused from Day 05), `Tag`/score badge via Day 01 tokens, `EmptyState`, `LoadingState`.

## Typography / Colors / Spacing / Cards / Buttons / Icons
Day 01 tokens exactly.

## Images / Assets
Resume thumbnails, if shown, use the same approach as Day 05 (A-11) — real preview or generic doc icon, not a generated static image per entry.

## Responsive Behavior
Preserve current responsive behaviour exactly; if the current implementation is a table, consider (but do not require) a card-list collapse on mobile if a table is currently unusably narrow — verify current mobile behaviour before deciding whether this is in scope.

## Existing Functionality To Preserve
**Everything** — real history listing from `historyService.ts`, any filter/sort, any view/restore/delete action on a history entry, pagination if present.

## Files To Inspect
`app/dashboard/history/page.tsx` (full), `lib/historyService.ts` (read-only, confirm the exact data shape already available).

## Files To Modify
`app/dashboard/history/page.tsx` — presentation only, including the `ListRow` consolidation.

## Files To Create
None expected (`ListRow` already exists from Day 05).

## Files That Must NOT Be Changed
`lib/historyService.ts`.

## Implementation Steps
1. Inspect the full current page and `historyService.ts`'s real data shape.
2. Apply `PageHeader`.
3. Replace existing row markup with `ListRow`, mapping real fields (title, date, score, actions) — verify no field is lost in the swap.
4. Add/restyle empty and loading states using real conditions (no history yet vs. still fetching).

## Antigravity Execution Instructions
Standard 20-step protocol, adapted as in Day 11 (no PDF reference; internal consistency target, specifically matching Day 05's Recent Resumes list styling). STEP 14 functional QA must include exercising every real action available on a history row (view/restore/delete/etc., whichever exist).

## Live Server Verification
Phase 1 at `/dashboard/history`, tested with an account that has multiple history entries and one with none.

## Visual Comparison Checklist
Adapted per Day 11 — consistency with Day 05's `ListRow` usage and the overall design system.

## Functional QA
Every real action on a history entry (view/restore/delete/filter/sort/pagination — whichever exist) exercised and confirmed unchanged in behaviour.

## Accessibility QA
List rows are proper links/buttons; any destructive action (delete) has a confirmation step if it already did, preserved; empty state has real heading/body text.

## Regression Tests
Full Phase 6; confirm Day 05's `ListRow` component is not altered in a way that regresses the Dashboard's Recent Resumes section (shared-component impact check per `11_Verification_Protocol.md` Phase 6).

## Failure Cases
If `ListRow`'s prop shape doesn't cleanly cover a field this page needs that the Dashboard didn't (e.g. a "restore" action button), extend `ListRow`'s props additively rather than forking a second component.

## Rollback Plan
Revert `app/dashboard/history/page.tsx` to its pre-Day-13 version.

## Definition Of Done
Page visually consistent with the design system and using the shared `ListRow` component; all real history actions verified intact; full regression suite green (including Day 05's Dashboard, since `ListRow` is shared); owner asked whether a real reference design exists.

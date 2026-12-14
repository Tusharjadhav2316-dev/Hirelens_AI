# Day 09 — Job Search

## Objective
Rebuild `/dashboard/job-matcher`'s **UI layer** to match PDF page 2's structure (search panel, filter chips, listings/matched tabs, job cards, Saved Jobs + Application Tracker rail, AI Job Matching promo) **without** building any job-search backend, per `05_Job_Search_Boundary.md`. Preserve the existing `JDMatcherPanel` functionality by relocating it into the "AI Matched Jobs" tab.

## Reference
PDF page: **2** · Route: `/dashboard/job-matcher`

## ⚠ Scope Gate
**Read `05_Job_Search_Boundary.md` in full before starting.** This day is explicitly UI-layer-only; no job API, no scraping, no ranking engine, no new Firestore collections.

## Current Repository State
`app/dashboard/job-matcher/page.tsx` (36 lines): header ("Job Description Matcher", Beta badge), optional "optimizing for" chip, a 2-column grid containing `<JDMatcherPanel resume={resume} />`. **This is the entire current implementation.** No listings, filters, saved jobs, or tracker exist anywhere in the codebase.

## Target UI
Header: briefcase `IconTile`, "Job Search", subtitle, outlined "Track Applications" (disabled/coming-soon per the boundary doc). Search panel: Search Jobs / Location / Job Type fields + gradient "Search Jobs →" (wired to local state only — no real search executes; see below), filter chip row (Experience/Salary/Remote/Company/Date Posted, `FilterChip` component, local state only), "Clear Filters". Tab row: **Job Listings** / **AI Matched Jobs** (badge "New" — reconsider whether "New" is honest marketing copy or should be dropped; log the decision) + sort control. Job Listings tab: `EmptyState` ("Job search isn't connected yet.") since no data source exists. AI Matched Jobs tab: hosts the real, working `JDMatcherPanel`. Right rail: Saved Jobs (`EmptyState`), Application Tracker (5 status rows, all counts **0**, note explaining tracking arrives later), AI Job Matching `PromoBand` (CTA routes to the AI Matched Jobs tab, i.e. the real JD-matcher capability).

## Current vs Target Difference
- Current: single JD-matcher panel, no chrome. Target: full reference chrome (search/filters/tabs/rail) around the **same, preserved** JD-matcher capability, plus honest empty states for everything that has no backend.
- Current: no `JobCard`, `FilterChip`, `MatchRing`, or `CompanyAvatar` components exist. Target: all built as real, reusable, typed components — ready for a future sprint to wire with data, per D-07.

## Layout Specification
Search panel full width above a `grid-cols-1 lg:grid-cols-[1fr_320px]` split (main tab content + right rail), matching the reference's proportions.

## Component Specification
`JobCard` (props: logo/company/title/location/type/experience/salary/skills/matchPercent/postedAt/saved — **built but unused today** since there is no listings data to pass it; may be exercised in Storybook-style isolation or simply left implemented-but-uninvoked, documented as such), `FilterChip` (label + chevron + active state, local-only), `MatchRing` (compact `ScoreRing` variant), `CompanyAvatar` (monogram fallback per A-07).

## Typography / Colors / Spacing / Cards / Buttons / Icons
Per `08_Design_System_Extraction.md`; match rings use the same green/amber colour bands as `ScoreRing`.

## Images / Assets
`CompanyAvatar` monogram fallback (A-07) — no real logos bundled.

## Responsive Behavior
- **Desktop:** as designed.
- **Tablet:** rail moves below the main tab content; search fields may wrap to 2 rows.
- **Mobile:** search fields stack fully; filter chips scroll horizontally within their own row; tabs remain visible and tappable at full width.

## Existing Functionality To Preserve
`JDMatcherPanel`'s complete resume-vs-JD matching flow — this is the sprint's highest-priority preservation target for this day (R-04). The "optimizing for {resume name}" chip's underlying logic.

## Files To Inspect
`app/dashboard/job-matcher/page.tsx` (full), `components/resume-builder/JDMatcherPanel.tsx` (full — understand its props/behaviour before relocating it).

## Files To Modify
`app/dashboard/job-matcher/page.tsx` — full rework; `JDMatcherPanel.tsx` presentation only if its outer chrome needs to adapt to living inside a tab (its internal logic untouched).

## Files To Create
`components/jobs/JobCard.tsx`, `components/jobs/FilterChip.tsx`, `components/jobs/CompanyAvatar.tsx`, `components/common/MatchRing.tsx` (or reuse `ScoreRing` with a compact variant prop — prefer this over a new component per the anti-over-abstraction rule), `components/jobs/ApplicationTrackerCard.tsx`, `components/jobs/SavedJobsCard.tsx`.

## Files That Must NOT Be Changed
`lib/jdMatcher.ts`, `/api/internal/jd-match`. No new Firestore collection, security rule, or API route.

## Implementation Steps
1. Read `05_Job_Search_Boundary.md` fully.
2. Inspect `JDMatcherPanel.tsx` to confirm its props and that it can be relocated into a tab without behavioural change.
3. Build `JobCard`, `FilterChip`, `CompanyAvatar`, `ApplicationTrackerCard`, `SavedJobsCard` as pure, data-driven components (no data fetching inside them).
4. Build the search panel and filter row with local-only state (no network calls on "Search Jobs →" — show the Job Listings empty state instead, or a brief "connect a job provider to search" message).
5. Build the tab row; move `JDMatcherPanel` into the "AI Matched Jobs" tab; Job Listings tab renders `EmptyState`.
6. Build the rail: `SavedJobsCard` and `ApplicationTrackerCard` both in their honest empty/zero states, plus the `PromoBand`.
7. Disable/point "Track Applications" at a coming-soon affordance.
8. Confirm no network call to any external job API exists anywhere in the new code (Network tab check).

## Antigravity Execution Instructions
Standard 20-step protocol, with STEP 8 explicitly checked against `05_Job_Search_Boundary.md`'s "Day 09 DOES NOT" list before writing any code. STEP 14 functional QA must include a full JD-match run inside the relocated panel to prove zero regression, plus confirming every other control (search, filters, tracker, saved jobs) is either genuinely inert-but-honest or points at a coming-soon affordance — never silently broken.

## Live Server Verification
Phase 1 at `/dashboard/job-matcher`, including opening DevTools Network tab throughout to confirm no external job-API calls are ever made.

## Visual Comparison Checklist
Full 20-point Phase 2 against PDF page 2, understanding that data-bearing regions will show empty states rather than the reference's example content — compare *structure/style*, not populated content, for those regions.

## Functional QA
`JDMatcherPanel` fully functional inside its new tab location; search/filter controls behave predictably (no dead clicks — either show the empty state or a clear "not available yet" response); "Track Applications" shows its coming-soon affordance rather than erroring or doing nothing silently.

## Accessibility QA
Tabs are real Radix tabs (keyboard arrow-navigable); filter chips are buttons with `aria-pressed`; empty states have a heading and explanatory text, not icon-only.

## Regression Tests
Full Phase 6, with special emphasis on `JDMatcherPanel`'s end-to-end behaviour matching its pre-Day-09 behaviour exactly.

## Failure Cases
If relocating `JDMatcherPanel` into a tab breaks its layout assumptions (e.g. it expected a specific parent width), fix the wrapper, not the panel's internals.

## Rollback Plan
Revert `app/dashboard/job-matcher/page.tsx` to its 36-line original; delete the new `components/jobs/*` files; `JDMatcherPanel.tsx` reverts to its original placement.

## Definition Of Done
Page matches PDF page 2's structure and styling per the 20-point checklist, with every data-less region showing an honest empty state (verified: zero fabricated numbers, zero external API calls); `JDMatcherPanel` fully preserved and functional in its new location; full regression suite green; boundary compliance explicitly re-confirmed against `05_Job_Search_Boundary.md`'s checklist.

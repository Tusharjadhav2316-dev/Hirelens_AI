# Day 01 — Design System Foundation + AppShell

## Objective
Establish the token, typography, and shared-primitive foundation every later day depends on: retune `globals.css` to the reference's brand/semantic/feature tokens, load real fonts, raise the border radius, and build the 18 shared components identified in `09_Shared_Component_Strategy.md` (TopHeader, PageHeader, IconTile, ScriptAccent, UpgradeCard, SidebarUserBlock, Avatar, ScoreRing, MetricBar, Tag, SegmentedToggle, EmptyState, LoadingState, InsightRow, PromoBand, StatCard, ActionCard groundwork). Rework `Sidebar.tsx` labels/order and add the two missing items.

## Reference
- PDF pages: **all 10** (cross-cutting patterns section of `01_Reference_Page_Inventory.md`)
- Route: shell affects all 8 authenticated routes; no route is dedicated to this day
- No single reference image — this day implements the repeated chrome observed across every page

## Current Repository State
- `app/globals.css` (177 lines): unmodified shadcn neutral tokens, zero brand chroma. See `02_Repository_Audit.md`.
- `app/layout.tsx`: fonts stubbed as plain objects, nothing loaded.
- `components/Sidebar.tsx` (228 lines): 9 items, wrong order/labels vs. reference, no Upgrade card, no user footer, no Profile Settings entry.
- `components/Navbar.tsx` (149 lines): bell + user menu, no search.
- `components/ui/{button,card,input,label,dialog}.tsx`: thin CVA-based shadcn set, functioning and reusable.
- `app/dashboard/layout.tsx`: flex shell, `max-w-7xl` content container.

## Target UI
Left icon+label sidebar with 10 items in reference order, active-item pill+bar treatment, an Upgrade to Pro card near the bottom, and a user block (avatar/name/email) beneath it. Top header with a wide search field (placeholder "Search for jobs, skills, tools, or ask HireLens…"), a `Ctrl K` keycap chip, a bell with a red dot, and a user chip. All authenticated pages get access to a consistent `PageHeader` (icon tile + H1 + subtitle + right actions + script accent), `IconTile`, `ScoreRing`, `MetricBar`, `Tag`, `SegmentedToggle`, `EmptyState`, `LoadingState`, `InsightRow`, `PromoBand`.

## Current vs Target Difference
- Current: near-black `--primary`, zero brand chroma. Target: indigo/violet gradient brand, blue accent, tinted feature colours.
- Current: no font loaded. Target: geometric sans + script accent face, both loaded via `next/font`.
- Current: `--radius: 0.625rem`. Target: `0.875rem`.
- Current: Sidebar 9 items, no Upgrade card, no user block. Target: 10 items in reference order + both.
- Current: Navbar has no search. Target: TopHeader with `GlobalSearchInput` + `Ctrl K` chip.
- Current: no donut/bar/chip/toggle/empty-state primitives exist anywhere. Target: all built once, reused everywhere.

## Layout Specification
Sidebar and header positions/dimensions are **unchanged** (`lg:pl-16` reservation, fixed sidebar, `Navbar` height) — only their internal content and styling change, per "do not change the sidebar/header unnecessarily" *except where the reference requires it*. `PageHeader` renders as a full-width tinted rounded panel at the top of each page's content area, inside the existing `max-w-7xl` container (final container width confirmed/adjusted per-page on that page's own day if a 4-column layout genuinely requires more room — not changed globally today).

## Component Specification
See `09_Shared_Component_Strategy.md` for full prop-level responsibility of each component. Key anatomy:
- **IconTile**: `size` (36/44/56px), `variant` (feature colour key), rounded-square, icon centred.
- **ScoreRing**: SVG circular progress, centred `{value}` + smaller `/100`, optional status pill below, size variant (compact for cards, large for hero score).
- **MetricBar**: label left, track+fill, `{value}%` right, semantic colour prop.
- **Tag**: pill, variant (`matched`/`missing`/`suggested`/`neutral`/`removable` with an ✕).
- **SegmentedToggle**: Radix `Tabs`-based, 2+ options, compact pill track.
- **EmptyState**: icon + heading + one-line body + optional action; `variant="error"` reuses the same anatomy.
- **PromoBand**: full-width gradient panel, sparkle/feature icon, headline, body, CTA button, optional trailing `ScriptAccent`.
- **ScriptAccent**: renders children in `--font-script`, `-4°` to `-8°` rotation, optional flourish SVG (`04_Asset_and_Image_Requirements.md` A-10).

## Typography
Add `--font-sans` (real, via `next/font/google`) and `--font-script` (via `next/font/google`). Both `UNCONFIRMED — VERIFY DURING IMPLEMENTATION`, candidates listed in `08_Design_System_Extraction.md`. Apply the full scale table from that document to new/updated components only — no global heading-tag restyle today.

## Colors
Add per `08_Design_System_Extraction.md`: `--brand-primary`, `--brand-primary-hover`, `--brand-gradient-from/-to`, `--brand-accent`, `--brand-surface`, `--brand-surface-2`, `--success/-surface/-border`, `--warning/-surface`, `--danger/-surface`, `--info/-surface`, `--feature-{resume|ats|jobs|cover|interview|roadmap|coach|history}` + `-surface` companions. Retune `--primary`, `--background`, `--card`, `--border`, `--muted-foreground` toward the reference's values (`SAMPLE FROM PDF DURING IMPLEMENTATION`). Provide matching `.dark` values for every new token.

## Spacing
No global spacing utility changes; new components use the scale in `08_Design_System_Extraction.md` directly in their own markup.

## Cards / Surfaces
Retune `components/ui/card.tsx` defaults: radius from the new `--radius`, hairline border, soft/low shadow (`shadow-card` token) — **do not** add a new elevated variant unless a specific page's own day requires it (auth card, modals).

## Buttons / Controls
Extend `components/ui/button.tsx` with a `gradient` variant (brand gradient background, used for every primary CTA in the reference) alongside existing variants — do not remove or rename existing variants.

## Icons
Continue using `lucide-react` at the sizes in `08_Design_System_Extraction.md`. No new icon dependency today except the hand-authored social/brand SVGs are **not** part of Day 01 (they land with Day 03/04 where they're first used).

## Images / Assets
None consumed today beyond token/font setup. `04_Asset_and_Image_Requirements.md` A-01/A-02/A-03 (logo mark, wordmark, favicon) are needed by the Sidebar/TopHeader today — mark as `ASSET NOT FOUND`; use a temporary text "HireLens" wordmark in the interim if the mark isn't ready, never a placeholder unrelated icon.

## Image Generation Requirement
Not applicable to this day (no illustration). Brand mark/wordmark are simple enough to hand-author as SVG rather than "generate" — see `04_Asset_and_Image_Requirements.md`.

## Responsive Behavior
- **Desktop (≥1024px):** sidebar as designed (icon-only, hover/expand per existing behaviour — unchanged), header fully visible with search field at a comfortable width.
- **Tablet (640–1023px):** header search field narrows or collapses to an icon that expands on tap; sidebar behaviour unchanged (existing responsive logic preserved).
- **Mobile (<640px):** sidebar becomes the existing drawer (`isOpen`/`setIsOpen`, unchanged mechanism); header shows menu button + collapsed search icon + bell + avatar only, per current `Navbar` mobile pattern extended, not replaced.

## Existing Functionality To Preserve
Sidebar navigation to all 9 current routes; mobile drawer open/close; theme toggle; notification bell (even though inert — do not remove); user menu (profile/logout); auth guard behaviour of `ProtectedRoute`; every existing page's own functionality (not touched today, but must still render since it depends on the shell).

## Files To Inspect
`app/globals.css`, `app/layout.tsx`, `components/Sidebar.tsx`, `components/Navbar.tsx`, `components/ui/*.tsx`, `app/dashboard/layout.tsx`, `contexts/AuthContext.tsx`, `lib/profileService.ts` (for C-03's user-subtitle question).

## Files To Modify
`app/globals.css`, `app/layout.tsx`, `components/Sidebar.tsx`, `components/Navbar.tsx`, `components/ui/button.tsx`, `components/ui/card.tsx`, `components/ui/input.tsx`.

## Files To Create
`components/shell/TopHeader.tsx`, `components/shell/GlobalSearchInput.tsx`, `components/shell/SidebarUserBlock.tsx`, `components/shell/UpgradeCard.tsx`, `components/common/PageHeader.tsx`, `components/common/IconTile.tsx`, `components/common/ScriptAccent.tsx`, `components/common/EmptyState.tsx`, `components/common/LoadingState.tsx`, `components/common/PromoBand.tsx`, `components/common/InsightRow.tsx`, `components/common/Tag.tsx`, `components/common/SegmentedToggle.tsx`, `components/common/ScoreRing.tsx`, `components/common/MetricBar.tsx`, `components/common/MonogramAvatar.tsx`, plus `components/ui/tabs.tsx`, `avatar.tsx`, `progress.tsx`, `dropdown-menu.tsx`, `tooltip.tsx`, `textarea.tsx` (Radix wrappers), `public/brand/*` placeholders per the asset doc.

## Files That Must NOT Be Changed
`app/api/**`, `agent-service/**`, `contexts/AuthContext.tsx`, `contexts/ResumeContext.tsx`, `lib/atsEngine.ts`, `lib/atsAnalyzer.ts`, `lib/jdMatcher.ts`, any Firestore rules file, every existing feature page (`resume-analyzer`, `job-matcher`, `builder`, `agent`, `interview-trainer`, `cover-letter`, `career-coach`, `history`, `settings`) — their own days handle them.

## Implementation Steps
1. Inspect current tokens, fonts, Sidebar, Navbar, `ui/` primitives, and `profileService.ts` fully before changing anything.
2. Add `next/font` loaders in `app/layout.tsx`; wire `--font-sans`/`--font-script` into `globals.css`'s `@theme inline` block.
3. Add/retune tokens in `:root` and `.dark` per `08_Design_System_Extraction.md`; raise `--radius`.
4. Extend `ui/button.tsx` (gradient variant) and `ui/card.tsx` (radius/border/shadow); add the 5 missing Radix-based `ui/` primitives.
5. Build the 15 new `common/`/`shell/` components, each driven by typed props, no page-specific logic inside them.
6. Rework `Sidebar.tsx`: reorder to the reference sequence, rename labels (routes unchanged), add "Profile Settings" pointing at `/dashboard/settings`, mount `UpgradeCard` and `SidebarUserBlock` (wired to real `AuthContext` user data; subtitle per C-03's resolution — real field or omitted, never hardcoded).
7. Rework `Navbar.tsx` into `TopHeader` (or extend in place — implementer's call, but the file should end up owning the search bar): mount `GlobalSearchInput` with the `Ctrl K` chip and keyboard shortcut registration (opens an empty/coming-soon panel on submit — no search index exists, per `07_Future_Sprint_Boundaries.md`); keep the existing bell and user-menu behaviour.
8. Do not touch any page under `app/dashboard/(builder|resume-analyzer|job-matcher|agent|interview-trainer|cover-letter|career-coach|history|settings)/`.

## Antigravity Execution Instructions
STEP 1 Read this document and `08_Design_System_Extraction.md`, `09_Shared_Component_Strategy.md`, `11_Verification_Protocol.md` in full.
STEP 2 Inspect all "Files To Inspect" above.
STEP 3 Re-review the cross-cutting patterns section of `01_Reference_Page_Inventory.md` (all 10 PDF pages) since this day has no single reference image.
STEP 4 Confirm current Sidebar/Navbar/token/font behaviour before changing anything; run the app once in its current state and screenshot it for a before/after comparison.
STEP 5 Implement per the Implementation Steps above.
STEP 6 Reuse `ui/button.tsx`/`card.tsx`/`input.tsx` — extend, do not replace.
STEP 7 Do not touch any individual feature page.
STEP 8 Do not add a search backend, notification backend, or any new route.
STEP 9 `npm run dev`.
STEP 10 Open **every one of the 15 routes** listed in `11_Verification_Protocol.md` Phase 6.
STEP 11 Compare Sidebar/TopHeader against the reference's cross-cutting pattern description on at least 3 different pages (e.g. Dashboard, ATS Analyzer, Interview Trainer artboards).
STEP 12 Fix discrepancies.
STEP 13 Repeat the comparison.
STEP 14 Test: sidebar nav, mobile drawer, theme toggle, user menu/logout, search field focus + `Ctrl K` shortcut (opens the coming-soon panel, does not error).
STEP 15 Test responsive behaviour at 1440/1024/768/390.
STEP 16 Run `npm test` and `npm run build`.
STEP 17 Check DevTools Console on every route.
STEP 18 Check DevTools Network on every route (no 404s from new asset references).
STEP 19 Confirm all 15 routes still load and their own (unmodified) content still renders.
STEP 20 Mark Day 01 complete only when all of the above pass.

## Live Server Verification
Per `11_Verification_Protocol.md` Phase 1, using the cross-cutting-pattern description in `01_Reference_Page_Inventory.md` as the reference since no single PDF page is this day's target.

## Visual Comparison Checklist
Full 20-point checklist from `11_Verification_Protocol.md` Phase 2, applied to Sidebar and TopHeader specifically, cross-checked against their appearance on at least 3 different pages.

## Functional QA
Sidebar navigation (all 10 items, correct routes); mobile drawer open/close; theme toggle in both directions; bell (opens, shows empty state, does not error); user menu (profile link, logout); search field (`Ctrl K` opens it, typing does not error, submit shows coming-soon).

## Accessibility QA
Sidebar items are a real nav list with accessible names; active item indicated by more than colour alone (icon/pill/bar); search input has a label/`aria-label`; bell and avatar buttons have `aria-label`; focus ring visible on every new interactive element; keyboard `Ctrl K` shortcut does not trap focus.

## Regression Tests
Full Phase 6 protocol: all 15 routes, `npm run build`, `npm test`, console/network clean, dark mode checked, `git diff package.json` empty (Radix already installed — confirm no version bump was needed; if one was, log it).

## Failure Cases
If a new token value makes an existing page illegible (e.g. white-on-white from an unchanged hardcoded utility interacting badly with a new background token), the token value is wrong — fix the token, do not patch the individual page today. If the font swap breaks a layout (label wraps in the sidebar, button text overflows), that specific spacing may need a minor adjustment in the affected shared component only.

## Rollback Plan
Revert `globals.css`, `app/layout.tsx`, `Sidebar.tsx`, `Navbar.tsx`, `ui/button.tsx`, `ui/card.tsx`, `ui/input.tsx` to their pre-Day-01 versions; delete the new `shell/`/`common/` directories and the new `ui/` Radix wrappers. Because no other day's work has landed yet when this rollback would occur, this fully restores the pre-sprint state.

## Definition Of Done
All 20 Definition-of-Done items from the master instructions, specifically: Sidebar and TopHeader match the reference's cross-cutting description; all 15 routes load with no console/network errors; existing sidebar/nav/theme/auth functionality intact; all 18 shared primitives exist, typed, and are ready for consumption by Days 02–14; full regression suite green; documentation updated with the actual font/colour values sampled during implementation (replacing every `SAMPLE FROM PDF DURING IMPLEMENTATION` / `UNCONFIRMED` marker with the confirmed value or an explicit "still unconfirmed, owner asked").

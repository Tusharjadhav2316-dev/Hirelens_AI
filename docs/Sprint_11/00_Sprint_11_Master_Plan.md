# Sprint 11 — Finalized UI Implementation (Master Plan)

> **Sprint number confirmed from the repository**, not assumed: `docs/` contains `Sprint_01`–`Sprint_06`, `Sprint_08`, `Sprint_09`, `Sprint_10`, and `01_Master_Roadmap.md` lists slot 11 as **"Premium UI/UX Redesign"**. This sprint fills that slot with the finalized reference implementation.

## Sprint Objective
Bring the existing HireLens application's pages to the **already-approved** finalized UI reference (the provided PDF), page by page, without redesigning creatively, without rewriting working architecture, and without breaking existing functionality.

**One page / design = one implementation day.** 14 days total (see day map below and `20_Day_Assignment_Rationale` in `06_Decision_Log_UI.md`).

## Headline Repository Findings (verified, not assumed)

| Finding | Evidence | Consequence |
|---|---|---|
| **There is no landing page.** `app/page.tsx` (36 lines) is a redirect stub: authenticated → `/dashboard/agent`, otherwise → `/login`. | `app/page.tsx` read in full | Landing is **category E (does not exist)** — built from scratch on Day 02, and the root redirect logic must change for unauthenticated visitors. |
| **Design tokens are default shadcn greyscale.** `--primary: oklch(0.205 0 0)` — zero chroma (near-black). | `app/globals.css` lines 18–49 | The reference's indigo/violet brand palette **cannot** be expressed with current tokens. A token layer is required (Day 01) and it is the one genuinely shared, blocking change in this sprint. |
| **No fonts are actually loaded.** `app/layout.tsx` declares `const geistSans = { variable: "--font-geist-sans" }` — a plain object stub, not a `next/font` loader. | `app/layout.tsx` lines 7–8 | Typography in the reference cannot be matched until real font loading is added (Day 01). |
| **`public/` contains only stock Next.js SVGs** (`next.svg`, `vercel.svg`, `window.svg`, `globe.svg`, `file.svg`). | `find public -type f` | **Every** brand mark, illustration, and company logo in the reference is missing. See `04_Asset_and_Image_Requirements.md`. |
| **No global search component exists.** `Navbar.tsx` has `Bell` + user menu only. | `components/Navbar.tsx` | The reference's persistent "Search for jobs, skills, tools, or ask HireLens… Ctrl K" bar is new (Day 01). |
| **Sidebar exists but differs in labels, order, and content.** 9 items; no "Upgrade to Pro" card; no user footer block. | `components/Sidebar.tsx` lines 27–35 | Sidebar rework on Day 01. **Routes are preserved** — only labels/order/chrome change. |
| **Job Search is not a job search.** `/dashboard/job-matcher` (36 lines) renders `JDMatcherPanel` — a resume-vs-one-JD matcher. No listings, no saved jobs, no application tracker. | `app/dashboard/job-matcher/page.tsx` | **Category F.** Day 09 implements the approved **UI layer only** against empty/unavailable states. See `05_Job_Search_Boundary.md`. |
| Interview Trainer, AI Agent, Resume Builder, ATS Analyzer, Cover Letter, Career Coach, History, Settings **all exist** and are substantial. | route + component inventory | Mostly category B/C — visual/structural rework, not new construction. |
| **The reference PDF contains two different ATS Analyzer designs.** | PDF pages 1 and 8 | Unresolved conflict — documented, not silently resolved. See `03_Reference_Conflicts.md`. |

## Route Naming Conflict (documented, not resolved unilaterally)
The reference sidebar labels do not match current routes:

| Reference label | Current route | Current label |
|---|---|---|
| ATS Analyzer | `/dashboard/resume-analyzer` | Resume Analyzer |
| Job Search | `/dashboard/job-matcher` | Job Matcher |
| Profile Settings | `/dashboard/settings` | (settings) |
| Cover Letters | `/dashboard/cover-letter` | Cover Letter |
| Home | `/dashboard` | Dashboard |

**Decision: change labels, keep routes.** The instruction "DO NOT CHANGE ROUTES" is explicit, and renaming routes would break existing `Link` targets, the agent's `launch_interview_trainer` deep-link, and any bookmarks. Route renaming is logged as a separate future consideration in `06_Decision_Log_UI.md`.

## Day Map

| Day | Page / Scope | Route | Ref PDF page | Classification |
|---|---|---|---|---|
| 01 | **Design System Foundation + AppShell** (tokens, fonts, Sidebar, TopHeader, shared primitives) | shared | all (derived) | C — structural, shared |
| 02 | Landing Page | `/` | 4 | **E — does not exist** |
| 03 | Sign In | `/login` | 9 | B — visual rework |
| 04 | Sign Up | `/signup` | 10 | B — visual rework |
| 05 | Dashboard / Home | `/dashboard` | 5 | C — structural rework |
| 06 | AI Career Agent | `/dashboard/agent` | 7 | B — visual rework (structure already matches) |
| 07 | Resume Builder | `/dashboard/builder` | 6 | C — structural rework (4-column) |
| 08 | ATS Analyzer | `/dashboard/resume-analyzer` | 1 **and** 8 (conflict) | C — structural rework |
| 09 | Job Search | `/dashboard/job-matcher` | 2 | **F — UI layer only** |
| 10 | Interview Trainer | `/dashboard/interview-trainer` | 3 | C — structural rework |
| 11 | Cover Letters | `/dashboard/cover-letter` | **none** | B — design-system alignment only |
| 12 | Career Coach | `/dashboard/career-coach` | **none** | B — design-system alignment only |
| 13 | Resume History | `/dashboard/history` | **none** | B — design-system alignment only |
| 14 | Profile Settings | `/dashboard/settings` | **none** | B — design-system alignment only |

**Days 11–14 have no approved reference design.** They are included because they are live, sidebar-linked pages that will look visibly broken beside the newly-restyled pages once Day 01 lands. Their scope is strictly *token/primitive alignment* — no new sections, no invented layouts. This is explicitly flagged for the product owner: **if reference designs for these four pages exist but were not supplied, request them before Day 11.**

## Pages in the Reference That Are NOT Implemented This Sprint
- **Career Roadmap** — appears as a feature card in the landing grid (PDF page 4) and as "View Roadmap →" on the dashboard (PDF page 5). The roadmap places this in a **separate future sprint**. Day 02/05 render the card/link but point it at a "coming soon" state; no roadmap page is built. See `07_Future_Sprint_Boundaries.md`.
- **Upgrade to Pro / Pricing** — the sidebar upgrade card, "Pricing" nav item, and "Upgrade Now" CTAs appear throughout the reference. Payments are a **future sprint**. These render as static UI linking to a non-functional/coming-soon target. **No Stripe, no checkout, no entitlement logic.**
- **"Track Applications" / Application Tracker** (PDF page 2) — no data model exists. UI-layer only with an empty state; see `05_Job_Search_Boundary.md`.

## Documents In This Sprint Folder
| File | Purpose |
|---|---|
| `00_Sprint_11_Master_Plan.md` | This file |
| `01_Reference_Page_Inventory.md` | Full PDF audit, page by page |
| `02_Repository_Audit.md` | Complete route/component/asset/token audit |
| `03_Reference_Conflicts.md` | Reference-vs-reference and reference-vs-repo conflicts |
| `04_Asset_and_Image_Requirements.md` | Every missing asset + image-generation specs |
| `05_Job_Search_Boundary.md` | Job Search scope fence |
| `06_Decision_Log_UI.md` | UI implementation decisions |
| `07_Future_Sprint_Boundaries.md` | What must not be built |
| `08_Design_System_Extraction.md` | Colors/type/spacing/shape/depth/icons/motion from the reference |
| `09_Shared_Component_Strategy.md` | Which components to create, reuse, modify |
| `10_Risk_Register_UI.md` | Risks with impact/probability/mitigation/verification |
| `11_Verification_Protocol.md` | The mandatory live-server visual + functional QA procedure |
| `Day_01_…` through `Day_14_…` | One implementation day per page |

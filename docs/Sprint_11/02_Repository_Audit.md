# Sprint 11 — Complete Repository Audit

> Verified by direct inspection of the supplied repository. Line counts and paths are actual. Nothing here is inferred from prior sprint documentation.

## Route Inventory (all `page.tsx` files)
| Route | File | Lines | Reference? | Day | Classification |
|---|---|---|---|---|---|
| `/` | `app/page.tsx` | 36 | PDF 4 | 02 | **E — redirect stub, no landing page exists** |
| `/login` | `app/login/page.tsx` | 178 | PDF 9 | 03 | B — visual rework |
| `/signup` | `app/signup/page.tsx` | 247 | PDF 10 | 04 | B — visual rework |
| `/dashboard` | `app/dashboard/page.tsx` | 112 | PDF 5 | 05 | C — structural rework |
| `/dashboard/agent` | `app/dashboard/agent/page.tsx` | 350 | PDF 7 | 06 | B — visual rework |
| `/dashboard/builder` | `app/dashboard/builder/page.tsx` | 23 | PDF 6 | 07 | C — thin wrapper over `ResumeEditor` |
| `/dashboard/resume-analyzer` | `app/dashboard/resume-analyzer/page.tsx` | 472 | PDF 1 + 8 | 08 | C — structural rework |
| `/dashboard/job-matcher` | `app/dashboard/job-matcher/page.tsx` | 36 | PDF 2 | 09 | **F — reference feature unsupported** |
| `/dashboard/interview-trainer` | `app/dashboard/interview-trainer/page.tsx` | 279 | PDF 3 | 10 | C — structural rework |
| `/dashboard/interview-trainer/setup` | `.../setup/page.tsx` | — | none | 10 (in-scope, token align) | B |
| `/dashboard/interview-trainer/room` | `.../room/page.tsx` | — | none | 10 (in-scope, token align) | B |
| `/dashboard/cover-letter` | `app/dashboard/cover-letter/page.tsx` | 412 | **none** | 11 | B — alignment only |
| `/dashboard/career-coach` | `app/dashboard/career-coach/page.tsx` | — | **none** | 12 | B — alignment only |
| `/dashboard/history` | `app/dashboard/history/page.tsx` | 185 | **none** | 13 | B — alignment only |
| `/dashboard/settings` | `app/dashboard/settings/page.tsx` | 279 | **none** | 14 | B — alignment only |

No other routes exist. There is **no** `/pricing`, `/product`, `/solutions`, `/resources`, `/career-roadmap`, `/forgot-password`, or `/applications` route — all of which the reference links to. See `07_Future_Sprint_Boundaries.md`.

## Layout & Shell
- `app/layout.tsx` — root layout. **Fonts are stubbed, not loaded:** `const geistSans = { variable: "--font-geist-sans" }` and the same for mono. These are plain objects; no `next/font/google` or `next/font/local` call exists.
- `app/dashboard/layout.tsx` — `ProtectedRoute` → flex shell → `Sidebar` (fixed, `lg:pl-16` reserved) → `Navbar` → `<main>` with `ResumeProvider` and `max-w-7xl` container, padding `p-4 sm:p-6 lg:p-8`, background `bg-gray-50 dark:bg-slate-950`.
- **Consequence for Day 01:** the reference's page-header panel sits *inside* the content area, so `PageHeader` is a content-level component, not a shell change. But the reference's `max-w` appears wider than `max-w-7xl` for the 4-column pages (Resume Builder, ATS Variant B) — **flagged as a shell container change on Day 01**, affecting all dashboard pages, so regression testing must cover every route.

## Component Inventory (55 files)
**Shell / shared (5):** `Navbar.tsx` (149), `Sidebar.tsx` (228), `ProtectedRoute.tsx`, `ThemeProvider.tsx`, `ThemeToggle.tsx`
**UI primitives (5):** `ui/button.tsx`, `ui/card.tsx`, `ui/dialog.tsx`, `ui/input.tsx`, `ui/label.tsx` — a **very thin** shadcn subset. No `badge`, `select`, `tabs`, `checkbox`, `progress`, `avatar`, `tooltip`, `dropdown-menu`, `textarea`, `skeleton`. The reference needs all of these.
**Agent (6 + 12 artifacts):** `agent/AgentActivityTrace.tsx`, `ArtifactCanvas.tsx`, `ArtifactRenderer.tsx`, `ConversationPane.tsx`, `InterviewSetup.tsx`, `QuickActions.tsx`; artifacts: `ATSScoreCard`, `CoverLetterPreview`, `InterviewFeedbackCard`, `InterviewQuestionCard`, `InterviewReportCard`, `InterviewSetupSummary`, `JobResultCard`, `ResumeDiffCard`, `ResumePreviewCard`, `SkillGapCard`, `TaskProgress`, `TrainerAnswerFeedback`, `TrainerInterviewReport`, `TrainerQuestionCard` (14 total)
**Interview trainer (8):** `CameraPreview`, `InterviewConfigForm`, `InterviewProgressPanel`, `InterviewRoom`, `MediaConsentPanel`, `MicrophoneControl`, `RoleInput`, `VoiceOutputControl`
**Resume builder (5 + 7 forms + 4 preview):** `AIImprovementModal`, `ATSScorePanel`, `JDMatcherPanel`, `OptimizerModeSelector`, `ResumeEditor`; forms: `AchievementsForm`, `CertificationsForm`, `EducationForm`, `ExperienceForm`, `PersonalInfoForm`, `ProjectsForm`, `SkillsForm`; preview: `ResumePreview`, `TemplateSwitcher`, templates `MinimalistTemplate`/`ModernTemplate`/`ProfessionalTemplate`
**PDF (1):** `pdf/PdfEditableViewer.tsx`

**Notably absent** and required by the reference: global search, page header, stat card, action card, empty state, loading skeleton, segmented toggle, filter chip, donut/ring progress, area chart, avatar cluster, script-accent element, upgrade card.

## Design Token Audit (`app/globals.css`, 177 lines)
Current `:root` is the **unmodified shadcn neutral default**:
```
--radius: 0.625rem;
--primary: oklch(0.205 0 0);          /* near-black, ZERO chroma */
--secondary/--muted/--accent: oklch(0.97 0 0);
--destructive: oklch(0.577 0.245 27.325);
--border/--input: oklch(0.922 0 0);
--chart-1..5, --sidebar-* : all present, all greyscale or generic
```
Plus custom scrollbar vars (`--scrollbar-track/-thumb/-thumb-hover`) and a `.dark` block.

**The reference brand palette (indigo/violet primary, blue accent, green/amber/red semantics, soft tinted surfaces) is not representable by these tokens.** Existing pages therefore hardcode Tailwind utilities (`bg-blue-600`, `text-slate-900`, `bg-emerald-50`, etc.) — confirmed throughout `dashboard/page.tsx`, `job-matcher/page.tsx`, `Sidebar.tsx`. Day 01 introduces brand tokens **additively** and pages migrate to them per-day; a global find-and-replace of hardcoded utilities is explicitly **not** in scope (too high a regression surface).

## Sidebar Audit (`components/Sidebar.tsx`)
Current items (in order): AI Career Agent *(isPrimary)*, AI Interview Trainer, Dashboard, AI Career Coach, Resume Builder, Resume Analyzer, Job Matcher, Cover Letter, Resume History. **9 items. No Profile Settings entry** even though `/dashboard/settings` exists. No Upgrade card. No user footer block.

Reference: **10 items** in this order — Home, AI Agent, Resume Builder, ATS Analyzer, Job Search, Cover Letters, Interview Trainer, Career Coach, Resume History, Profile Settings — plus Upgrade card and user footer.

Gap: label changes ×7, order change, **add Profile Settings**, add Upgrade card, add user footer.

## Navbar Audit (`components/Navbar.tsx`)
Has: mobile menu button, `Bell` notification icon (with `sr-only` label), `User`/`LogOut` menu. **No search field.** Reference requires a wide search input with a `Ctrl K` chip and a user chip showing name + subtitle ("Student • CSE" — note: **no such field exists in the user model**; see `03_Reference_Conflicts.md`).

## Asset Audit (`public/`)
```
public/next.svg      public/vercel.svg    public/window.svg
public/globe.svg     public/file.svg
```
**Five default Next.js scaffold SVGs. Nothing else.** No HireLens logo, no favicon beyond default, no illustrations, no company logos, no avatars. Every visual asset in the reference must be generated or sourced — see `04_Asset_and_Image_Requirements.md`.

## Dependency Audit (`frontend/package.json`)
Present: `@hookform/resolvers`, `class-variance-authority`, `clsx`, `date-fns`, `docx`, `file-saver`, `firebase`, `firebase-admin`, `framer-motion`, `lucide-react`, `next`, `pdf-lib`, `pdf-parse`, `radix-ui`, `react`, `react-dom`, `react-hook-form`, `react-pdf`, `react-to-print`, `sonner`, `tailwind-merge`, `zod`.

Relevant to this sprint:
- `lucide-react` ✅ — covers essentially every icon in the reference. **Exception:** brand glyphs (Google, GitHub, LinkedIn, X, YouTube, Instagram, and the Google/Microsoft/Amazon/Flipkart company logos). `lucide-react` deliberately does not ship brand logos. See asset doc.
- `framer-motion` ✅ — available for the reference's subtle motion; no new animation library needed.
- `radix-ui` ✅ — available for the missing primitives (tabs, select, checkbox, dropdown, tooltip, progress, avatar). **No new dependency required.**
- **No charting library.** The dashboard's Activity Overview area chart (PDF 5) has no library. Options documented on Day 05 (hand-rolled SVG vs. adding `recharts`) — a genuine dependency decision, logged rather than assumed.
- **No font package usage** — fonts are stubbed (above).

## Backend / Functional Surfaces That Must Keep Working
`app/api/`: `agent/chat`, `ai-improve`, `ai-insights`, `career-coach`, `cover-letter`, `interview/*`, `internal/ats-score`, `internal/jd-match`, `jd-refine`, `parse-pdf` (verify exact list during implementation). Contexts: `AuthContext`, `ResumeContext`. Services: `lib/atsEngine.ts`, `atsAnalyzer.ts`, `jdMatcher.ts`, `historyService.ts`, `profileService.ts`, `verifyAuth.ts`, `agentUsageService.ts`, `agentStreamClient.ts`, `interviewTrainerSessionService.ts`. Python `agent-service/`.

**None of these are touched by this sprint.** Any day that appears to require a backend change must stop and log it per `06_Decision_Log_UI.md`.

## Existing Test Suites (must continue to pass)
`frontend/tests/` — includes `agentQuickActions`, `agentActivityTrace`, `agentAttachments`, `agentToolContracts`, `agentStreamClient`, `agentSafety` and later interview/trainer suites; `agent-service/tests/` Python suites. Verify the full list with `ls frontend/tests` at Day 01 start.

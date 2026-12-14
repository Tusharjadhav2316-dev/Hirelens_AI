# Sprint 11 — Reference Conflicts and Unconfirmed Items

> Per the "DO NOT GUESS" rule: where the reference and the repository disagree, or where the reference is ambiguous, the conflict is recorded here and **not silently resolved**. Items marked **BLOCKING** should be settled by the product owner before the affected day begins.

## C-01 — Two different ATS Analyzer designs — **BLOCKING (Day 08)**
The PDF contains two materially different ATS Analyzer layouts.

| | Variant A (PDF page 1) | Variant B (PDF page 8) |
|---|---|---|
| Header action | solid "Analyze Another Resume →" | outlined "Analyze History" |
| Input row | Upload card · JD card (link + textarea + inline Analyze button) · Sample JD card | Your Resume (dropzone + uploaded-file row) · Job Description (textarea + char counter + sample chips) · Tips rail |
| Analyze trigger | inline button inside the JD card | **full-width gradient bar** below the input row |
| Results columns | 3 (Analysis Results / Resume Preview / right stack) | 4 (ATS Score / Keyword Analysis / Resume Preview / Insights stack) |
| Keyword display | counts only ("Matched 18/20") | full **pill-tag clouds** in green/red/amber |
| Score bars | Skills/Experience/Education/**Keyword** Match | Skills/Experience/Education/**Formatting** |
| Strengths / Improvements | two dedicated panels | folded into "Key Insights" |

**Recommendation (not a decision): Variant B.** It is the more resolved design — it shows a real uploaded-file state, a character counter, sample-JD chips, and the keyword tag clouds that the existing `atsAnalyzer.ts` output can actually populate. Variant A's "Analysis completed in 12 seconds" also implies a timing metric the engine does not currently expose.
**Action required:** confirm which variant is canonical. Day 08 is written against **Variant B** with Variant A's deltas listed, and must be re-pointed if the owner chooses A.

## C-02 — "GPT-4o" model selector — **BLOCKING (Day 06)**
PDF page 7 shows a model selector reading **"GPT-4o ⌄"** beneath the agent composer.
**Repository reality:** HireLens uses **OpenRouter**, and `21_Tech_Stack.md` plus the agent service record the model as a Gemini flash model. There is no OpenAI integration and no model-switching capability anywhere in the codebase.
**Options:** (a) render the control showing the *actual* configured model name, non-interactive; (b) render a functional selector limited to models the app genuinely supports; (c) omit the control.
**Day 06 is written for option (a)** — it reproduces the control's placement and styling but labels it truthfully and disables interaction, because shipping a "GPT-4o" label would be a false claim about the product, and shipping a working model switcher is unrequested backend scope. **Confirm.**

## C-03 — User subtitle "Student • CSE" — non-blocking
Every authenticated reference page shows the user chip as "Tushar Jadhav / Student • CSE".
**Repository reality:** the user model (Firebase Auth + `profileService.ts`) has no "role"/"course"/"headline" field of this kind. **Verify `profileService.ts`'s schema at Day 01.**
**Day 01 approach:** render the second line from an existing profile field if one genuinely fits; otherwise render the user's email (which the reference also shows in the sidebar footer) and omit the subtitle. **Do not invent a field, and do not hardcode "Student • CSE".**

## C-04 — All reference data is example data — non-blocking but pervasive
Every page shows a fully-populated happy path: ATS score 88, 12 applications, 3 interviews, 47 profile views, 5 job listings with match percentages, 4 saved jobs, an application tracker with counts, 3 practice sessions with scores, a 30-day activity chart, "500K+ students", "4.8/5 rating", "95% report career growth".
**Repository reality:** several of these have **no data source at all** (applications, interviews, profile views, saved jobs, application tracker, job listings, practice-session score history, activity timeseries). Others do exist (resume score via `atsAnalyzer.ts`, resume history via `historyService.ts`).
**Rule for every day: do not fabricate production data.** Where a metric has no source, implement the reference's *card* with a documented empty state. Per-page detail is in each day's "Error / Empty / Loading States" section. The marketing statistics on public pages (500K+, 4.8/5, 95%) are **copy, not user data**, and are reproduced as static copy — but flagged to the owner as claims they are responsible for.

## C-05 — No dark-mode reference — non-blocking
The app has working dark mode (`ThemeProvider.tsx`, `ThemeToggle.tsx`, `.dark` block in `globals.css`). The PDF is light-mode only.
**Approach:** dark mode **must not be removed** (that would be removing existing functionality to match a screenshot — explicitly forbidden). Day 01 defines dark-mode values for every new brand token by inference from the existing `.dark` block's conventions. Dark mode is verified on every day but judged against *internal consistency*, not against the reference.

## C-06 — No mobile/tablet reference — non-blocking
No responsive artboards exist. Each day's Responsive Behavior section specifies conservative adaptation derived from the existing breakpoint usage (`sm:`, `lg:` in `dashboard/layout.tsx` and `Sidebar.tsx`). **Do not invent a distinct mobile design.**

## C-07 — Reference nav links to non-existent routes — non-blocking
Public nav shows Product ⌄, Solutions ⌄, Resources ⌄, Pricing; the sidebar upgrade card links to an upgrade flow; the dashboard shows "View Roadmap →"; Job Search shows "Track Applications".
**Repository reality:** none of these routes exist.
**Approach:** render the controls exactly as designed but point them at a safe target (a disabled state, or an in-page "coming soon" affordance). **Do not create routes** (explicitly forbidden) and **do not build the destination features**. Logged in `07_Future_Sprint_Boundaries.md`.

## C-08 — Sidebar has no Profile Settings entry but the route exists — non-blocking
`/dashboard/settings` exists and is substantial (279 lines) but is absent from `Sidebar.tsx`'s 9 items. The reference includes "Profile Settings" as the 10th item. Day 01 adds it — this is a genuine gap the reference correctly closes.

## C-09 — Route names vs. reference labels — resolved, logged
See `00_Sprint_11_Master_Plan.md` → "Route Naming Conflict". **Labels change, routes do not.**

## C-10 — Landing page vs. current root redirect — resolved, logged
`app/page.tsx` currently redirects unauthenticated users to `/login`. Introducing a landing page at `/` requires changing that behaviour for unauthenticated visitors (authenticated → `/dashboard/agent` is preserved). This is a genuine functional change required by the approved design; it is logged with impact/risk/rollback in `06_Decision_Log_UI.md` and is the one behavioural change Day 02 is permitted to make.

## C-11 — Company logos (Google/Microsoft/Amazon/Flipkart) — non-blocking, asset issue
PDF page 2 and page 7 show real company logos on job cards. These are third-party trademarks; `lucide-react` does not ship them and they cannot be generated. See `04_Asset_and_Image_Requirements.md` → A-07 for the fallback (monogram avatar) and the trademark note.

## C-12 — Script-accent typography — non-blocking, asset/font issue
The handwritten accent ("Same You. Bigger Opportunities." etc.) appears on **every** page and is central to the brand feel. The specific typeface is **NOT IDENTIFIABLE** from the PDF.
**Approach:** Day 01 selects a freely-licensed script face from `next/font/google` (candidates: Caveat, Kalam, Patrick Hand) and documents the choice; the owner should confirm or supply the intended font. Marked `UNCONFIRMED — VERIFY DURING IMPLEMENTATION`.

## C-13 — Primary typeface — non-blocking
The body/heading face is a geometric sans similar to Poppins/Outfit/Plus Jakarta Sans, but is **NOT DEFINITIVELY IDENTIFIABLE** from the PDF. Current code stubs Geist but loads nothing. Day 01 picks one, documents it, and flags it for confirmation.

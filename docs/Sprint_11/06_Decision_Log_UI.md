# Sprint 11 — UI Implementation Decision Log

### D-01 — Re-tokenize existing design tokens rather than build a parallel system
**Why:** `app/globals.css` already uses the correct mechanism (Tailwind v4 `@theme inline` over CSS variables) with the correct token *names*; only the *values* are the unmodified shadcn greyscale default. **What:** retune values, keep names, add new brand/semantic/feature tokens additively. **Impact:** every page touches these tokens, so Day 01 carries the sprint's highest regression risk (R-01). **Files:** `app/globals.css`. **Risk:** Critical, mitigated by an all-route regression pass. **Rollback:** revert `globals.css`; no other file depends on new token values structurally (they degrade to old values, not breakage).

### D-02 — Do not mass-replace hardcoded Tailwind utilities
**Why:** Pages like `dashboard/page.tsx` and `Sidebar.tsx` use literal utilities (`bg-blue-600`) rather than tokens. **What:** leave them as-is; each page migrates to tokens on its own implementation day. **Impact:** the app will look visually inconsistent *between* Day 01 and a page's own day — expected and acceptable mid-sprint. **Risk:** Low. **Rollback:** N/A — no change made.

### D-03 — Real font loading replaces the stub
**Why:** `app/layout.tsx` currently assigns `{ variable: "--font-geist-sans" }` as a plain object — no font is ever loaded. **What:** load real fonts via `next/font/google` for both the primary sans and the script accent, self-hosted per Next.js defaults. **Impact:** every page's metrics shift slightly; must land before any page's pixel-tuning (R-05). **Files:** `app/layout.tsx`, `app/globals.css`. **Risk:** High but necessary and one-time. **Rollback:** revert to the stub (visually reverts to system-font rendering).

### D-04 — Landing hero illustration is generated, not sourced from stock
**Why:** explicit instruction against stock substitution; no matching asset exists in the repo. **What:** documented as `IMAGE GENERATION REQUIRED` (A-04) with a full brief; not generated during this documentation pass. **Impact:** Day 02 cannot be pixel-perfect until the asset exists; the day's plan proceeds with a placeholder block sized/positioned exactly where the final asset goes, clearly marked, so layout work isn't blocked on the asset. **Risk:** Medium (R-07).

### D-05 — Auth-page product collages are built from real components, not images
**Why:** they depict actual product UI (score rings, metric bars, resume card) with specific numbers; a flat generated image would bake in numbers indistinguishable from fabricated user data. **What:** compose from the same `ScoreRing`/`MetricBar`/card primitives Day 01 creates, as static marketing composition (clearly not wired to any real account). **Impact:** more implementation work than dropping in an image, but avoids a data-truthfulness violation and reuses Day 01 primitives. **Risk:** Low.

### D-06 — Company logos use a monogram fallback, not generated or bundled trademarks
**Why:** Google/Microsoft/Amazon/Flipkart marks are third-party trademarks; AI generation would produce inaccurate facsimiles, and bundling real assets needs licensing review. **What:** `CompanyAvatar` renders an initials monogram on a deterministic tint. **Impact:** visually simpler than the reference on job cards; flagged to the owner as a candidate for a future authorized-asset pass. **Risk:** Medium (R-16).

### D-07 — Job Search page implements UI-layer only; existing `JDMatcherPanel` is preserved, not deleted
**Why:** explicit sprint boundary; deleting working functionality to match a screenshot is explicitly forbidden. **What:** see `05_Job_Search_Boundary.md` in full — new job-search chrome built and styled; no data, no provider, no new collections; `JDMatcherPanel` kept reachable (placement decided on Day 09). **Impact:** the page will look populated in structure but empty in data until a future sprint. **Risk:** Medium (R-03, R-04, R-13).

### D-08 — "GPT-4o" label corrected to the actual configured model
**Why:** the repository uses OpenRouter/Gemini, not OpenAI; shipping "GPT-4o" would misrepresent the product. **What:** Day 06 renders the model-selector control's position/styling but labels it with the true model and disables interaction unless multi-model support is confirmed to exist. **Impact:** minor copy/behaviour deviation from the reference, logged as required by the "document conflicts, don't silently choose" rule. **Risk:** Low (C-02).

### D-09 — Sidebar/header changes are isolated to one implementation day with mandatory all-route regression
**Why:** these are shared components affecting all 8 authenticated pages (R-02). **What:** Day 01 owns them; every other day only *consumes* the result. **Impact:** if Day 01 is delayed, every subsequent day is blocked (see `09_Shared_Component_Strategy.md` ordering constraint). **Risk:** managed via the mandatory Phase 6 regression protocol.

### D-10 — Root route (`/`) behaviour changes for unauthenticated visitors only
**Why:** a landing page is required by the reference and does not currently exist; `app/page.tsx` is presently a pure redirect stub. **What:** unauthenticated `/` renders the landing page instead of redirecting to `/login`; authenticated `/` still redirects to `/dashboard/agent`, unchanged. **Impact:** this is the one behavioural/routing-adjacent change in the sprint, and it is a genuine requirement of the approved design, not an invented one. **Files:** `app/page.tsx`. **Risk:** Medium (R-12), mitigated by testing both auth states plus session-expiry.

### D-11 — Charting library decision deferred to Day 05, not assumed here
**Why:** the Dashboard's Activity Overview area chart has no existing implementation or library. **What:** Day 05 evaluates hand-rolled SVG vs. adding a charting dependency and logs the choice there, since it is the only genuine new-dependency candidate in the sprint. **Risk:** Low-Medium (R-14).

### D-12 — Days 11–14 (Cover Letters, Career Coach, History, Settings) get token/primitive alignment only
**Why:** no reference design exists for these four live pages. Inventing layouts for them would violate "do not creatively redesign" and "do not invent additional sections." **What:** swap hardcoded colors/radii for new tokens and reuse new shared primitives (cards, buttons, icon tiles) where they already conceptually fit the existing layout; no structural changes. **Impact:** flagged to the product owner — if designs exist but weren't supplied, request them before Day 11. **Risk:** Medium (R-18).

### D-13 — Social proof / testimonial content is flagged as an owner decision, not fabricated by default
**Why:** a named testimonial and "500K+" claim require the owner to confirm authenticity; documentation mode cannot verify real-world claims. **What:** Day 02 implements the *component* and asks the question; it does not assume the content is fabricated or ship it silently. **Risk:** Medium (R-17).

### D-14 — Two ATS Analyzer reference variants: build against Variant B, pending confirmation
**Why:** see `03_Reference_Conflicts.md` C-01. Variant B is more implementable against the real `atsAnalyzer.ts` output (keyword tag clouds, uploaded-file state, character counter). **What:** Day 08 is written for Variant B with Variant A's deltas documented as an appendix so re-pointing is fast if the owner prefers A. **Risk:** Medium (R-06) — must be confirmed before Day 08 begins.

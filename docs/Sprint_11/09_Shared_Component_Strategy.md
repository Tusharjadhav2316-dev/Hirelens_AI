# Sprint 11 — Shared Component Strategy

> Principle: **only create a component the repository audit shows is genuinely repeated.** Over-abstraction and unnecessary refactoring are explicitly out of scope. Each row below cites how many reference pages use the pattern.

## CREATE — justified by repetition across reference pages

| Component | Used on (ref pages) | Why it must be shared | Day |
|---|---|---|---|
| `TopHeader` (replaces/extends `Navbar`) | all 8 authenticated pages | Search + `Ctrl K` + bell + user chip is identical everywhere and currently doesn't exist | 01 |
| `GlobalSearchInput` | all 8 | The search field with keycap chip; extracted so the header stays readable | 01 |
| `PageHeader` | 6 (ATS, Job Search, Trainer, Builder, Agent, Dashboard variant) | Icon tile + H1 + subtitle + right actions + script accent — the most repeated composite in the product | 01 |
| `IconTile` | all 10 (dozens of instances) | Rounded tinted square + feature-coloured icon. The single most repeated atom in the reference. | 01 |
| `ScriptAccent` | all 10 | Script-font phrase, rotated, optional SVG flourish. Needs the script font + consistent rotation. | 01 |
| `UpgradeCard` | all 8 (sidebar) | Identical on every authenticated page | 01 |
| `SidebarUserBlock` | all 8 | Avatar + name + email footer | 01 |
| `Avatar` / `MonogramAvatar` | all 10 | No avatar primitive exists; needed for user chip, sidebar, testimonials, job cards | 01 |
| `StatCard` | 1 heavily (Dashboard ×4) + Trainer progress | 4 near-identical instances on one page justifies it; reused by Trainer | 05 |
| `ActionCard` | 2 (Dashboard quick actions ×5, Landing features ×6) | 11 instances across two pages | 02/05 |
| `ScoreRing` (donut) | 5 (ATS ×2, Builder, Agent, Trainer) | Donut with centre value + `/100` + status pill. Appears in 5 places with identical anatomy. | 01 |
| `MetricBar` | 5 (ATS ×2, Builder, Agent, Trainer) | Labelled horizontal bar + right-aligned % with semantic colouring | 01 |
| `Tag` / `KeywordTag` | 4 (ATS B, Job Search, Agent, Trainer focus areas) | Pill tag with semantic variants (matched/missing/suggested/neutral/removable) | 01 |
| `SegmentedToggle` | 3 (ATS ×2 "Original/ATS View" & "Desktop/Mobile", Builder) | Radix Tabs-based | 01 |
| `EmptyState` | **every page with dynamic data** | The most important component in this sprint — the reference shows no empty states, and the data-truthfulness rule makes them mandatory | 01 |
| `CardSkeleton` / `LoadingState` | every data page | Same reason | 01 |
| `FilterChip` | 2 (Job Search ×6, ATS sample chips) | Chip with chevron + active state | 09 |
| `CompanyAvatar` | 2 (Job Search, Agent suggested jobs) | Monogram fallback for company logos (see asset doc A-07) | 09 |
| `JobCard` | 2 (Job Search list, Agent suggested-jobs mini variant) | Complex, repeated; mini variant via prop | 09 |
| `InsightRow` / `ChecklistRow` | 6 | Status dot/check + text row, used in strengths, improvements, insights, tips, "Why practice with AI" | 01 |
| `PromoBand` | 5 (ATS ×2, Dashboard, Agent-adjacent, Trainer pro-tip) | Full-width gradient band with icon + headline + body + CTA | 01 |
| `AuthSplitLayout` | 2 (Sign In, Sign Up) | Identical two-column marketing/form split | 03 |
| `SocialAuthButtons` | 2 | Google/GitHub/LinkedIn row | 03 |
| `TrustRow` | 2 | 3-item trust strip under auth cards | 03 |
| `StatStrip` | 3 (Landing, Sign In, Sign Up) | 500K+ / 4.8/5 / 95% row | 02 |
| `StepTracker` | 3 (Landing 3-step, Sign Up 3-step, Dashboard career journey 4-node) | Numbered nodes + connectors; horizontal | 02 |
| `PublicNav` + `PublicFooter` | 3 (Landing, Sign In, Sign Up) | Shared public chrome | 02 |

## EXTEND — do not rewrite
| Existing file | Change | Risk |
|---|---|---|
| `components/ui/button.tsx` | Add `gradient` variant + sizes; keep all existing variants | Low — CVA additive |
| `components/ui/card.tsx` | Retune default radius/border/shadow to reference | **Medium — used widely; regression-test every page** |
| `components/ui/input.tsx` | Add leading-icon support + size variant | Low-medium |
| `components/Sidebar.tsx` | Labels, order, +Profile Settings, +UpgradeCard, +UserBlock | **Medium — affects all 8 authenticated pages** |
| `components/Navbar.tsx` | Becomes `TopHeader` (or is extended in place) — add search + user chip | **Medium — affects all 8** |
| `app/dashboard/layout.tsx` | Possible container max-width change | **High blast radius — regression-test every route** |
| `app/globals.css` | Token retune + new tokens | **Highest blast radius in the sprint** |
| `app/layout.tsx` | Real font loading | Medium — affects all text everywhere |

## ADD via Radix (already installed — no new dependency)
`Tabs`, `Select`, `Checkbox`, `Progress`, `Avatar`, `DropdownMenu`, `Tooltip`, plus a `Textarea` primitive (plain element, no Radix needed).

## DO NOT CREATE (explicitly rejected to avoid over-abstraction)
| Rejected | Reason |
|---|---|
| `AppShell` wrapper | `app/dashboard/layout.tsx` already **is** the shell. Wrapping it adds indirection with no benefit. |
| Generic `SectionHeader` | Only ~2 genuine uses; `PageHeader` + plain markup suffices |
| `PrimaryButton` / `SecondaryButton` as separate components | `ui/button.tsx` variants already cover this; separate components would fragment the API |
| `ErrorState` as distinct from `EmptyState` | One component with an `variant="error"` prop; the anatomy is identical |
| `ProgressIndicator` generic | `ScoreRing`, `MetricBar`, and `StepTracker` are three genuinely different things; a generic wrapper would be worse |
| `AIInsightCard` | Too page-specific; `InsightRow` inside a normal `Card` covers every instance |
| A charting abstraction | One chart exists (Dashboard). Build it directly or with a library — don't abstract over n=1 |

## Directory Plan
```
components/
  shell/        TopHeader, GlobalSearchInput, SidebarUserBlock, UpgradeCard
  common/       PageHeader, IconTile, ScriptAccent, EmptyState, LoadingState,
                PromoBand, InsightRow, Tag, SegmentedToggle, ScoreRing,
                MetricBar, StatCard, ActionCard, MonogramAvatar, StepTracker, StatStrip
  public/       PublicNav, PublicFooter, AuthSplitLayout, SocialAuthButtons, TrustRow
  jobs/         JobCard, FilterChip, CompanyAvatar
  ui/           (existing shadcn primitives — extended, plus new Radix wrappers)
```
Existing `components/agent/`, `components/interview-trainer/`, `components/resume-builder/`, `components/pdf/` are **left in place**. No relocation, no renaming — moving them would create import churn across the whole app for zero visual benefit.

## Ordering Constraint
**Day 01 must land before any page day**, because every subsequent day consumes these primitives. Days 02–14 are otherwise independent of each other and may be reordered if needed, with one exception: Day 03 creates `AuthSplitLayout`, which Day 04 consumes — so **Day 03 precedes Day 04**.

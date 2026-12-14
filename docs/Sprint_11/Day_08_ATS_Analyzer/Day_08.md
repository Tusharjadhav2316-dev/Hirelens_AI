# Day 08 — ATS Analyzer

## Objective
Rework `/dashboard/resume-analyzer` to match the reference's **Variant B** design (PDF page 8) — pending owner confirmation per C-01 — with Variant A's deltas available as an appendix if the owner prefers it instead.

## ⚠ Pre-Implementation Gate
**Do not start this day until the ATS design conflict (`03_Reference_Conflicts.md` C-01) is resolved by the product owner.** This document is written against Variant B.

## Reference
PDF pages: **1 (Variant A)** and **8 (Variant B — this day's target)** · Route: `/dashboard/resume-analyzer`

## Current Repository State
`app/dashboard/resume-analyzer/page.tsx` (472 lines) — the largest single page file in the app, already implementing upload, JD input, and analysis-result rendering against real `atsAnalyzer.ts`/`atsEngine.ts` output. Classification **C (structural rework)** — real functionality exists; layout/visual structure needs reworking to Variant B's 3-input-card + full-width-bar + 4-column-results structure.

## Target UI (Variant B)
Header: icon tile, "ATS Analyzer", subtitle, outlined "Analyze History" (clock icon). Row 1, 3 cards: **Your Resume** (dropzone + uploaded-file row with a green "✓ Ready" pill once a file is selected), **Job Description** (textarea + live character counter "N / 5000 characters" + Clear + 4 sample-role chips), **Tips for better results** + **Need a job description?** (rail). Full-width gradient **"✨ Analyze Resume"** bar. Results, 4 columns: **ATS Score** (`ScoreRing` + 4 `MetricBar`s), **Keyword Analysis** (3 `Tag` clouds: Matched/green, Missing/red, Suggested/amber, each with a count and a "+N more" overflow), **Resume Preview** (Desktop/Mobile toggle + Edit/Download/⋮), **Key Insights** + **Improvement Suggestions** + an "Improve with AI →" `PromoBand`-style card.

## Current vs Target Difference
- Current: **verify actual current layout** — 472 lines suggests substantial existing structure; determine whether it's closer to Variant A or B, or neither, before planning the diff precisely.
- Current: character counter, sample-role chips, and the 3-way keyword tag cloud almost certainly do not exist in this exact form — verify and add.
- Current: "Analyze History" action — verify whether a history view for ATS runs exists (distinct from general Resume History) or whether this should link to `/dashboard/history` filtered, or be net-new. **Do not invent a new history feature; link to the existing `/dashboard/history` if that's the closest real fit, and log the mapping decision.**

## Layout Specification
3-column input row (`grid-cols-1 lg:grid-cols-3`), full-width analyze bar beneath, 4-column results row (`grid-cols-1 xl:grid-cols-4`) collapsing per Responsive Behavior.

## Component Specification
`Tag` cloud grouped by variant with a section label and count (from Day 01); character counter as a small `ui/textarea.tsx` addition (character count prop); sample-role chips as outlined `Tag`/chip buttons that populate the JD textarea with a real sample text if one exists in the repo, or a clearly-labelled generic sample otherwise (do not silently fabricate a "real" job description and present it as authoritative — label it as a sample).

## Typography / Colors / Spacing / Cards / Buttons / Icons
Per `08_Design_System_Extraction.md`; keyword tags use `--success`/`--danger`/`--warning` surface variants.

## Images / Assets
None new.

## Responsive Behavior
- **Desktop:** 3-column input row, 4-column results as designed.
- **Tablet:** input row 2 columns (rail wraps below); results 2×2.
- **Mobile:** single column throughout; keyword tag clouds and resume preview scroll within their own container; the full-width analyze bar remains full-width and sticky-adjacent to the input cards for easy reach.

## Existing Functionality To Preserve
File upload (drag/drop + browse), JD text input, sample-JD/sample-role behaviour if it already exists in some form, the analyze action calling the real `atsAnalyzer.ts` pipeline, score/keyword/insight rendering from real results, resume preview toggle, edit/download actions, "Analyze History" destination (mapped per above).

## Files To Inspect
`app/dashboard/resume-analyzer/page.tsx` (full — this is essential given its size), `lib/atsAnalyzer.ts`, `lib/atsEngine.ts`, `components/resume-builder/ATSScorePanel.tsx` (shared with Day 07 — verify whether this page reuses it or has its own scoring display).

## Files To Modify
`app/dashboard/resume-analyzer/page.tsx` (primary), possibly `components/resume-builder/ATSScorePanel.tsx` if shared (coordinate with Day 07's changes — whichever day lands second should verify the other's changes didn't regress).

## Files To Create
`components/ats/KeywordTagCloud.tsx` (groups matched/missing/suggested), a character-count-aware `Textarea` addition (or a small wrapper `components/common/CountedTextarea.tsx`).

## Files That Must NOT Be Changed
`lib/atsAnalyzer.ts`, `lib/atsEngine.ts`, `/api/internal/ats-score`.

## Implementation Steps
1. **Confirm C-01 resolution before starting.**
2. Inspect the full 472-line current page to map exactly which of Variant B's elements already exist vs. need building.
3. Build `KeywordTagCloud` and the counted textarea.
4. Rework the input row into 3 cards matching Variant B; add sample-role chips (real behaviour, not decoration).
5. Add the full-width analyze gradient bar, wiring it to the existing analyze action (do not duplicate the analysis call — there should be exactly one trigger path).
6. Rework the results row into 4 columns using `ScoreRing`, `MetricBar`, `KeywordTagCloud`, the existing preview component, and `InsightRow` lists.
7. Resolve the "Analyze History" destination mapping and log it.

## Antigravity Execution Instructions
Standard 20-step protocol. STEP 1 explicitly includes re-reading `03_Reference_Conflicts.md` C-01 to confirm resolution before proceeding. STEP 3 reviews **both** PDF pages 1 and 8. STEP 14 functional QA: upload a real resume, paste a real JD, run analysis, confirm scores/keywords/insights reflect real engine output (not the reference's example numbers).

## Live Server Verification
Phase 1 at `/dashboard/resume-analyzer`, run a real analysis (not just static layout inspection) so the results columns are populated with genuine data for comparison.

## Visual Comparison Checklist
Full 20-point Phase 2 against PDF page 8 (or page 1, if the owner chose Variant A — re-derive the diff from this document's Variant A appendix note in that case).

## Functional QA
Upload/remove file; paste/clear JD; character counter updates live; sample-role chips populate the JD field; full-width Analyze bar triggers real analysis; results reflect genuine engine output; preview toggle, edit, download work; "Analyze History" navigates to its resolved destination.

## Accessibility QA
Character counter announced via `aria-live="polite"` (not overly chatty); dropzone is keyboard-operable (Enter/Space triggers file picker) in addition to drag/drop; keyword tags are readable text, not colour-only (include the category label, not just colour).

## Regression Tests
Full Phase 6; if `ATSScorePanel.tsx` is shared with Day 07, re-verify Resume Builder's ATS display after this day's changes.

## Failure Cases
If the "Analyze Resume" trigger ends up duplicated (one in the JD card per Variant A muscle-memory, one in the new full-width bar), remove the duplicate — there must be exactly one clear call to action.

## Rollback Plan
Revert `app/dashboard/resume-analyzer/page.tsx` and any shared `ATSScorePanel.tsx` changes; delete `KeywordTagCloud`/`CountedTextarea` if unused elsewhere.

## Definition Of Done
Page matches the **confirmed** reference variant per the 20-point checklist; real analysis pipeline verified end-to-end with genuine data; "Analyze History" destination resolved and documented; full regression suite green.

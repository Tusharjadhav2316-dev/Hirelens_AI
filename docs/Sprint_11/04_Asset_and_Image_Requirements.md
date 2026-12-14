# Sprint 11 — Asset and Image Generation Requirements

> **Repository asset reality:** `public/` contains only `next.svg`, `vercel.svg`, `window.svg`, `globe.svg`, `file.svg` — the default Next.js scaffold. **No HireLens brand asset of any kind exists.** Every item below is therefore `ASSET NOT FOUND`.
>
> **No images are generated during documentation mode.** This file records requirements only.

## Asset Register

| ID | Asset | Needed by | Status | Method |
|---|---|---|---|---|
| A-01 | HireLens logo mark (hex/lens glyph) | Days 01–14 (every page) | ASSET NOT FOUND | **Generate (SVG)** |
| A-02 | HireLens wordmark lockup | Days 01–04 | ASSET NOT FOUND | Generate (SVG) |
| A-03 | Favicon / app icon set | Day 01 | ASSET NOT FOUND | Derive from A-01 |
| A-04 | Landing hero illustration | Day 02 | ASSET NOT FOUND | **IMAGE GENERATION REQUIRED** — see below |
| A-05 | Sign In product-shot collage | Day 03 | ASSET NOT FOUND | **Build in DOM**, not an image — see note |
| A-06 | Sign Up product-shot collage | Day 04 | ASSET NOT FOUND | **Build in DOM**, not an image |
| A-07 | Company logos (Google, Microsoft, Amazon, Flipkart) | Days 06, 09 | ASSET NOT FOUND | **Do not generate** — fallback below |
| A-08 | Social brand glyphs (Google, GitHub, LinkedIn, X, YouTube, Instagram) | Days 02–04 | ASSET NOT FOUND | Source from an icon set with brand marks (see note) |
| A-09 | Testimonial / social-proof avatars (4–5 faces) | Days 02–04 | ASSET NOT FOUND | **Decision required** — see below |
| A-10 | Script-accent flourishes (curved arrow, underline stroke) | Days 01–10 | ASSET NOT FOUND | Generate (SVG) |
| A-11 | Resume document thumbnail (Recent Resumes rows) | Day 05 | ASSET NOT FOUND | Render from existing template components, or a generic doc SVG |
| A-12 | User avatar placeholder | Days 01–14 | ASSET NOT FOUND | Initials-monogram component (no image) |

---

## A-04 — IMAGE GENERATION REQUIRED: Landing Hero Illustration
- **Purpose:** the primary hero artwork on the landing page; carries the emotional promise of the product.
- **Exact location:** `/` landing page, hero section, right column — occupying roughly the right 55% of the hero band, vertically centred, bleeding toward the right page edge.
- **Approximate dimensions:** ~1400 × 900 px source (deliver @2x ≈ 2800 × 1800 for retina).
- **Aspect ratio:** ~3:2 (landscape).
- **Subject:** a single young professional (early-20s, backpack, casual jacket) seen **from behind / three-quarter rear**, looking outward and slightly upward toward a horizon. The figure is on the left-of-centre of the illustration, facing away from the viewer.
- **Composition:** figure in the lower-left third; a glowing, softly curving path/road sweeps from the figure's feet toward a distant city skyline in the upper-right; the skyline sits on the horizon line at roughly the upper third; broad open sky above with soft light. Ample uncluttered space in the upper-left and mid-right where UI pill-cards and the script accent are overlaid.
- **Lighting:** warm golden-hour light from the horizon, soft and diffuse; gentle rim light on the figure; no harsh shadows; an optimistic, sunrise (not sunset) feel.
- **Background:** light and airy — pale blue/lilac sky washing to near-white at the edges so it blends into the page's white background without a visible seam.
- **Colors:** must sit inside the brand palette — indigo/violet, brand blue, soft lilac, with warm amber/peach only in the horizon glow. Avoid saturated reds/greens.
- **Visual style:** premium SaaS editorial illustration — semi-realistic, painterly-but-clean, soft gradients, subtle atmospheric haze. **Not** flat corporate vector, **not** 3D render, **not** photographic stock, **not** cartoon.
- **Relationship to surrounding UI:** four white pill-cards ("Better Resume", "Dream Job", "Crack Interviews", "Grow Your Skills") and the script accent are layered on top — so the illustration must have low-detail, low-contrast regions in the upper-left and centre-right to keep that text legible. The right edge must be light enough for the testimonial card to sit over it.
- **Transparency:** **not required.** A solid image whose edges fade to the page background is preferred over alpha, to avoid halo artifacts. If the left edge cannot be made to blend, deliver with a transparent left-edge feather instead.
- **Format:** **WebP** primary (quality ~85), with a **PNG** fallback. Provide 1x and 2x.
- **Placement:** `frontend/public/images/landing/hero-career-journey.webp` (+ `.png`, + `@2x` variants).
- **Reference in app:** via `next/image` with `priority`, explicit `width`/`height`, and `sizes` set for the hero breakpoints — so it does not regress LCP. Alt text: "A young professional looking toward a city skyline along a glowing career path."

## A-05 / A-06 — Auth-page product collages: build in DOM, do not generate
PDF pages 9 and 10 show a collage of **actual HireLens UI cards** (Resume Score 91/100 with metric bars, Job Match 87%, Interview Readiness 78%, an AI Suggestion card, a mini resume card, skill chips, an ATS donut, a Google job card, floating action pills).
**Decision: compose these from real React components and CSS transforms, not from a generated image.** Reasons: they are product UI, so they stay truthful and crisp at any DPI; they reuse the very card/donut/chip primitives Day 01 creates; and a flat image of fake metrics would be a fabricated-data problem. The values shown (91/100, 87%, 78%) are **decorative marketing composition on a public page**, which is acceptable in the same way the "500K+" copy is — but they must be clearly static presentation, never wired to a real user's data. Documented on Days 03–04.

## A-07 — Company logos: do not generate, use monogram fallback
Google / Microsoft / Amazon / Flipkart marks are third-party trademarks. They must not be AI-generated (it would produce inaccurate trademark facsimiles) and should not be bundled without a licensing review.
**Fallback (Days 06, 09):** a `CompanyAvatar` component rendering the company's initial(s) on a deterministic tinted background, at the same size and radius as the reference's logo tile. If real logos are later desired, they should come from an authorized source (e.g. a logo API the company subscribes to, or assets provided by the owner) — **flagged for the owner, not decided here.**

## A-08 — Social/brand glyphs
Needed for Google/GitHub/LinkedIn sign-in buttons and footer socials. `lucide-react` (already installed) **does not include brand logos** — it removed them deliberately. Options: add a brand-icon set (e.g. `simple-icons` / `react-icons`), or hand-author the 6 required SVGs into `public/icons/` or an inline icon module. **Recommendation: hand-author the 6 SVGs** — avoids a new dependency for six glyphs and keeps bundle impact at zero. Decision logged on Day 03. Note that Google's sign-in button has brand guidelines the owner should be aware of.

## A-09 — Social-proof avatars: decision required
The landing/auth pages show 4–5 real human faces in an avatar cluster, plus a testimonial portrait attributed to a named person ("Tushar Jadhav, Software Engineer").
**This is a truthfulness question, not a design question.** Options:
1. **Generated/illustrated non-photoreal avatars** — safe, no likeness or consent issues, visually consistent with A-04's illustration style. **Recommended.**
2. Licensed stock photography — costs money, and pairing a stock face with a named testimonial implies a real endorsement that did not occur.
3. Abstract initial monograms — safest, but loses the reference's human warmth.
**Also flagged:** the testimonial quote and the named attribution are presented as a real customer endorsement. The owner is responsible for whether that endorsement is genuine. **Documentation mode does not resolve this** — it is raised on Day 02 as a blocking content question.

## A-10 — Script-accent flourishes
The accent phrases sometimes include a hand-drawn curved arrow (PDF 9, 10) or an underline stroke (PDF 9). These are decorative strokes, not type.
**Requirement:** 3–4 small SVG strokes (curved arrow right-down, curved arrow up-right, single underline swoosh), stroke-only, `currentColor`, ~120–200 px wide, placed at `frontend/public/images/accents/`. Generate as SVG; they are simple enough to hand-author.

## Font Requirements (not files, but assets in effect)
| Need | Status | Action |
|---|---|---|
| Primary sans (headings + body) | **UNCONFIRMED** — geometric sans, not definitively identifiable | Day 01 selects from `next/font/google` (Poppins / Outfit / Plus Jakarta Sans) and documents the pick; owner confirms |
| Script accent face | **UNCONFIRMED** | Day 01 selects (Caveat / Kalam / Patrick Hand); owner confirms |
| Mono | not visible in the reference | keep current stub or drop |

**Current state to fix:** `app/layout.tsx` stubs fonts as plain objects and loads nothing. Day 01 replaces this with real `next/font` loaders and wires `--font-sans` / a new `--font-script` into `globals.css` and the Tailwind theme.

## Asset Directory Plan
```
frontend/public/
  images/
    landing/hero-career-journey.webp        (A-04, + .png, + @2x)
    accents/arrow-curve-right.svg           (A-10)
    accents/arrow-curve-up.svg
    accents/underline-swoosh.svg
    avatars/social-proof-1..5.webp          (A-09, pending decision)
  brand/
    hirelens-mark.svg                       (A-01)
    hirelens-wordmark.svg                   (A-02)
    favicon.svg / icon-192.png / icon-512.png  (A-03)
  icons/
    google.svg github.svg linkedin.svg x.svg youtube.svg instagram.svg  (A-08)
```

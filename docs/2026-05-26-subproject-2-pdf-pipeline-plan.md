# Sub-project 2 — Resume & Cover-Letter PDF Pipeline · Implementation Plan (PROVISIONAL)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.
> **⚠ Provisional:** This plan is derived from the architecture only. Write a detailed spec (like `docs/2026-05-26-subproject-1-...-spec.md`) **before** executing, then refine these tasks with full code. Build approach: **functionality first, tests deferred.**

**Goal:** Turn the master profile into a per-job **tailored resume PDF** and a **cover-letter PDF**, with a live in-panel preview that matches the rendered PDF exactly.

**Architecture:** Build an HTML/CSS resume template from the stored `designSpec` (captured in SP1). Per job, Claude rewrites resume text (length-aware) + writes a cover letter; the panel shows a **live HTML preview** (the same markup the PDF renders from). On confirm, an **offscreen document** renders the HTML to PDF (service workers have no DOM). PDFs persist as base64 artifacts.

**Tech Stack:** TypeScript, esbuild, Chrome **offscreen API**, an HTML→PDF approach (evaluate: `chrome.offscreen` + print-to-PDF via a bundled renderer, or a JS PDF lib such as a paged HTML renderer). **Decision required in the spec.**

**Depends on:** SP1 (master profile, designSpec, Claude client, storage, logger).

---

## Open decisions to resolve in the SP2 spec

1. **HTML→PDF mechanism.** Options: (a) offscreen document + a paged HTML-to-PDF library bundled in; (b) render HTML to canvas → PDF. Pick one; verify font fidelity and multi-page handling.
2. **Template system.** How `designSpec` (columns, fonts, sizes, accent, section order) maps to a parameterized HTML/CSS template. One column first; two-column later.
3. **Length budgeting.** How section space limits are computed and passed into the tailoring prompt so text fits without overflow.
4. **Cover-letter template.** Letter layout + how much is templated vs. free text.

---

## File structure (anticipated)

```
src/shared/
  resume-template.ts      buildResumeHtml(profile, tailoredText, designSpec) -> HTML string
  cover-template.ts       buildCoverHtml(profile, letterText, designSpec) -> HTML string
  tailor-prompts.ts       tailorResumePrompt(), coverLetterPrompt() (length-aware)
src/background/
  tailor.ts               Claude calls: tailored resume text + cover letter text
  pdf-renderer.ts         offscreen render: HTML -> PDF base64
  offscreen.ts            offscreen document entry (DOM render target)
  artifacts.ts            save/list/get per-job PDF artifacts in storage
src/panel/views/
  document-review.ts      live preview (resume + cover) + edit + confirm-to-render
manifest.json             add "offscreen" permission + offscreen document
```

---

## Tasks (provisional)

### Task 1: Resume HTML template from designSpec
- **Files:** create `src/shared/resume-template.ts`.
- Steps: implement `buildResumeHtml(profile, tailored, designSpec)` producing a single-column HTML/CSS resume using designSpec fonts/sizes/accent/sectionOrder. Verify by writing a tiny harness page that renders the sample profile and eyeballing it in a browser. Commit.

### Task 2: Length-aware tailoring prompts
- **Files:** create `src/shared/tailor-prompts.ts`.
- Steps: `tailorResumePrompt(profile, jdText, sectionBudgets)` returns JSON of rewritten summary + per-role bullets within length limits; `coverLetterPrompt(profile, jdText)` returns letter body. Commit.

### Task 3: Tailor module (Claude calls)
- **Files:** create `src/background/tailor.ts`.
- Steps: `tailorResume(apiKey, profile, jd)` and `writeCoverLetter(apiKey, profile, jd)` calling the SP1 Claude client; normalize JSON output. Commit.

### Task 4: Offscreen document + PDF renderer
- **Files:** create `src/background/offscreen.ts`, `src/background/pdf-renderer.ts`; modify `manifest.json` (offscreen permission), `esbuild.config.mjs` (offscreen entry + html).
- Steps: implement offscreen creation, post HTML to it, render to PDF (per chosen mechanism), return base64. Verify a known HTML string yields a valid PDF (open it). Commit.

### Task 5: Artifact storage
- **Files:** create `src/background/artifacts.ts`.
- Steps: save/list/get `{ jobUrl, resumePdf, coverPdf, tailoredText, letterText, createdAt }`. Commit.

### Task 6: Document review UI (live preview + edit + confirm)
- **Files:** create `src/panel/views/document-review.ts`.
- Steps: render editable summary/bullets + cover-letter body on the left, live HTML preview (same markup as PDF) on the right; "Render PDF" triggers offscreen render; preview the resulting PDF. Commit.

### Task 7: Wire message types + background handlers
- **Files:** modify `src/shared/types.ts`, `src/background/index.ts`.
- Steps: add `tailorResume`, `writeCoverLetter`, `renderPdf`, artifact messages. Commit.

### Task 8: End-to-end manual verification
- Steps: with a saved profile + a pasted JD, generate tailored resume + cover letter, edit text, render PDFs, confirm previews match output. Fix, rebuild, re-verify. Commit.

---

## Done criteria
From a master profile + a job description, the extension produces an editable, live-previewed tailored resume and cover letter, and renders both to valid PDFs stored as artifacts. Ready for SP3 (fill + attach), which consumes these PDFs.

# Sub-project 4 — Per-Job Orchestration UI · Implementation Plan (PROVISIONAL)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.
> **⚠ Provisional:** Derived from the architecture only. Write a detailed spec before executing, then refine with full code. Build approach: **functionality first, tests deferred.**

**Goal:** Tie SP1–SP3 into the end-to-end per-job experience: detect a job page → prepare (tailor resume + cover letter + answers) → review everything in one place → fill the page → show a report. Matches screens 4–6 of `docs/ui-mockup.html`.

**Architecture:** A panel flow driven by the active tab. Background pushes ATS/form-detected state to the panel; the panel orchestrates calls into SP2 (generation) and SP3 (mapping/fill). One unified review screen combines document previews (SP2) and form answers (SP3) before the user triggers fill, then submits on the page themselves.

**Tech Stack:** TypeScript, `chrome.tabs`, panel ↔ background port for live state, SP1–SP3 modules.

**Depends on:** SP1, SP2, SP3.

---

## Open decisions to resolve in the SP4 spec
1. **JD scraping** — reuse/replace the old `jd-extractor` approach for any-ATS job text.
2. **State model** — how detected-form/prepared/filled state flows between background and panel (port pushes vs. polling).
3. **Caching** — store prepared artifacts per job URL so re-opening a job doesn't regenerate.
4. **Regeneration UX** — re-tailoring after edits without losing user changes.

---

## File structure (anticipated)

```
src/content/scrape-jd.ts        self-contained: page -> job title + JD text
src/background/
  scrape-coordinator.ts         run scrape in active tab, cache JD
  ats-state.ts                  active-tab detection + push to panel
src/panel/views/
  apply-detect.ts               screen 4: form-detected banner + job summary + Prepare
  apply-review.ts               screen 5: combined document + answers review (SP2 + SP3)
  apply-report.ts               screen 6: fill report + manual-needed items
  main.ts                       replace SP1 placeholder with the apply entry point
```

---

## Tasks (provisional)

### Task 1: JD scraping (content + coordinator)
- **Files:** create `src/content/scrape-jd.ts`, `src/background/scrape-coordinator.ts`.
- Steps: extract job title + JD text from the active tab; cache in session storage. Verify against `tests/fixtures/jd/*` and a live posting. Commit.

### Task 2: Active-tab ATS/form state push
- **Files:** create `src/background/ats-state.ts`; modify `src/background/index.ts` (port + tab listeners), `src/shared/types.ts` (push events).
- Steps: on tab change, run detection (SP3) and push `formDetected` state to the panel. Commit.

### Task 3: Detect screen
- **Files:** create `src/panel/views/apply-detect.ts`; modify `src/panel/views/main.ts`.
- Steps: show form-detected banner + job summary + "Prepare application" button (with no-auto-submit reassurance). Commit.

### Task 4: Prepare orchestration
- **Files:** modify `src/panel/app.ts` / a controller.
- Steps: on "Prepare", run (parallel) tailor resume + cover (SP2) and read-form + map (SP3); collect into a review model; cache per job URL. Commit.

### Task 5: Combined review screen
- **Files:** create `src/panel/views/apply-review.ts`.
- Steps: document previews (SP2 `document-review`) + editable form answers with auto/AI/low-confidence tags (SP3); "Fill the page" confirms → render PDFs → fill + attach. Commit.

### Task 6: Fill report screen
- **Files:** create `src/panel/views/apply-report.ts`.
- Steps: show filled/attached/needs-manual rows from the SP3 `FillReport`; reassure user to review + submit themselves; offer "re-open review". Commit.

### Task 7: End-to-end manual verification
- Steps: full run on a live Greenhouse and Lever job — detect → prepare → review/edit → fill + attach → report → user submits. Verify caching and regeneration. Fix, rebuild, re-verify. Commit.

---

## Done criteria
A user can land on a job application page and, from the side panel, prepare a tailored resume + cover letter + answers, review and edit them in one place, fill the page (files attached), and see a clear report — then submit themselves. This completes the end-to-end product described in `docs/2026-05-25-ai-job-application-architecture.md`.

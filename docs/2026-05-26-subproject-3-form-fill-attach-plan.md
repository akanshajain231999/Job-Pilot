# Sub-project 3 — Generic Form Fill + File Attach · Implementation Plan (PROVISIONAL)

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans.
> **⚠ Provisional:** Derived from the architecture only. Write a detailed spec before executing, then refine with full code. Build approach: **functionality first, tests deferred.** Reusable test data already exists in `tests/fixtures/` (Greenhouse/Lever/Workday samples).

**Goal:** On any ATS application page, detect the form, read its fields, map them from the master profile (deterministic) + Claude (custom questions), fill the page, and **attach the resume/cover PDFs** — all reviewed by the user, who submits manually.

**Architecture:** Content scripts injected via `chrome.scripting` read a generic form schema and perform fills in the page context. The background maps fields: canonical fields straight from the master profile, the rest answered by Claude with confidence. File attach is best-effort (real `<input type=file>` via `DataTransfer` → drop-zone synthetic `drop` event → manual-pick fallback). Nothing is auto-submitted.

**Tech Stack:** TypeScript, `chrome.scripting`, `DataTransfer`/synthetic events, SP1 Claude client. Note: content-script functions injected via `executeScript({ func })` must be **self-contained** (no imports).

**Depends on:** SP1 (profile, Claude client) and SP2 (resume/cover PDFs to attach).

---

## Open decisions to resolve in the SP3 spec
1. **Form detection heuristics** for any-ATS (file inputs, name/email fields, "apply" headings, known ATS hosts) and how to pick the right form when several exist.
2. **Canonical field matching** strategy (label/name/autocomplete matching → `CanonicalField`).
3. **Confidence policy** for AI answers and what gets flagged for review.
4. **Attach verification** — how to detect the site accepted the programmatic file vs. needs manual pick (including `event.isTrusted` rejections).
5. **Host permissions** — request `<all_urls>` or per-origin optional permissions at fill time.

---

## File structure (anticipated)

```
src/shared/
  form-types.ts          FormFieldSchema, FormSchema, CanonicalField, ValueMap, FillReport
  field-matchers.ts      label/name -> CanonicalField (deterministic)
  answer-prompts.ts      prompt to answer custom questions from profile + JD
src/content/
  detect.ts              self-contained: is there an application form?
  read-form.ts           self-contained: DOM -> FormSchema
  fill.ts                self-contained: write values into fields
  attach.ts              self-contained: attach PDF via input/drop, report fallback
src/background/
  form-mapper.ts         schema -> {canonical, aiAnswers, unfillable}
  fill-coordinator.ts    orchestrate read -> map -> stage -> fill -> report
manifest.json            host permissions for page access
```

---

## Tasks (provisional)

### Task 1: Form schema types + matchers
- **Files:** create `src/shared/form-types.ts`, `src/shared/field-matchers.ts`.
- Steps: define schema/canonical types; implement deterministic label→canonical matching. Commit.

### Task 2: Generic form detection (content)
- **Files:** create `src/content/detect.ts` (self-contained function).
- Steps: heuristics across ATSs; verify against `tests/fixtures/forms/greenhouse-application.html` and Lever/Workday samples loaded in a tab. Commit.

### Task 3: Form reader (content)
- **Files:** create `src/content/read-form.ts` (self-contained).
- Steps: walk inputs/selects/textareas/radio groups → `FormSchema` with labels, types, options, required. Verify on fixtures. Commit.

### Task 4: Field mapper (background)
- **Files:** create `src/background/form-mapper.ts`, `src/shared/answer-prompts.ts`.
- Steps: canonical values from profile; remaining fields → Claude answers with confidence; bucket unfillable (file/unknown). Commit.

### Task 5: Filler (content)
- **Files:** create `src/content/fill.ts` (self-contained).
- Steps: set text/select/radio/checkbox values, dispatch proper events; return per-field results. Verify on fixtures. Commit.

### Task 6: File attach (content)
- **Files:** create `src/content/attach.ts` (self-contained).
- Steps: implement the decision tree — real file input via `DataTransfer` → synthetic `drop` on drop zone → manual-pick fallback; verify which path succeeds. Test against a real Greenhouse/Lever upload field. Commit.

### Task 7: Fill coordinator + messages
- **Files:** create `src/background/fill-coordinator.ts`; modify `src/shared/types.ts`, `src/background/index.ts`.
- Steps: orchestrate detect→read→map→stage→fill→attach→report; add messages `detectForm`, `stageFill`, `fill`. Commit.

### Task 8: End-to-end manual verification
- Steps: on a live Greenhouse and a Lever posting, detect form, stage values, fill, attach the SP2 resume PDF, confirm the report; verify manual fallback path on a native-dialog uploader. Commit.

---

## Done criteria
On real Greenhouse and Lever application pages, the extension detects the form, fills canonical + AI-answered fields, attaches the resume/cover PDFs (or cleanly falls back to manual), and returns an accurate fill report — with no auto-submit. Ready for SP4 (orchestration UI).

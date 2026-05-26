# Job Pilot — AI-Driven Job Application Architecture

- **Date:** 2026-05-25
- **Status:** Design (approved in brainstorming, pre-implementation)
- **Scope:** Full end-to-end re-architecture. Replaces the prior Greenhouse-only,
  hand-tuned design.

---

## 1. Vision

Make applying to a job as close to one click as safely possible. The user sets up
**once**; from then on, on any job application page, the extension uses AI to:

1. tailor the resume to that job and produce an uploadable **PDF**,
2. write a tailored **cover letter** (PDF),
3. answer the application's form fields, and
4. fill the page (including attaching the resume/cover files),

…leaving the user to **review and click submit**.

> **Use AI as much as possible**, but keep a human in the loop at submit time.

---

## 2. Locked design decisions

| # | Decision | Choice |
|---|----------|--------|
| 1 | ATS coverage | **Any ATS, AI-driven** — read whatever form is on the page (Greenhouse, Lever, Workday, custom), no per-platform selectors as the primary path |
| 2 | Automation level | **Fill, user reviews & submits** — never auto-submit |
| 3 | Source of truth | **AI-extracted master profile** built once from the resume; drives all generation |
| 4 | Setup order | **API key first** (on launch), then resume + links, then parse → review |
| 5 | LinkedIn / GitHub | **Stored as links only** — no scraping; used to fill link fields |
| 6 | Resume output | **Per-job tailored PDF**; design captured once as a **reusable HTML/CSS template**, AI changes only the text per job |
| 7 | File attachment | **Best-effort auto-attach** (file input → drop zone) with **manual-pick fallback** |
| 8 | Hosting model | **Fully client-side** — BYO Anthropic key, no backend, data stays on device |
| 9 | Review UX | **Edit text, preview as PDF** — resume + cover letter are reviewed/edited as text/HTML with a **live preview identical to the PDF**; the PDF is rendered on confirm, never edited directly |
| 10 | Debug mode | **Toggleable verbose logging to the Chrome DevTools console** across all surfaces — when on, every log is printed; when off, quiet. For development and troubleshooting |
| 11 | UI / visual design | **Modern side-panel UI** (400px), Inter typography, **indigo accent `#5b5bf6`**, rounded cards, soft shadows, status pills. **Light + dark, following the OS** (`prefers-color-scheme`). Approved mockup: `docs/ui-mockup.html` |

> **Note:** LaTeX output was considered and explicitly deferred. Resume rendering uses
> HTML/CSS → PDF for now.

---

## 3. System surfaces (Chrome MV3 extension)

```mermaid
flowchart LR
    subgraph EXT[Chrome Extension]
        SP[Side Panel UI<br/>setup wizard, review, PDF previews]
        BG[Background Service Worker<br/>orchestrator, no DOM]
        CS[Content Scripts<br/>in the page]
        ST[(chrome.storage.local<br/>apiKey, masterProfile,<br/>resumeTemplate, links, artifacts)]
    end
    API[Anthropic API<br/>Claude]

    SP <-->|messages + port stream| BG
    BG -->|chrome.scripting inject| CS
    BG <--> ST
    BG <-->|https, BYO key| API
```

ASCII:

```
┌──────────────────────────────────────────────────────────────────────┐
│                          CHROME EXTENSION                              │
│  ┌────────────────┐   messages    ┌──────────────────────────────┐    │
│  │   SIDE PANEL    │ ◄───────────► │   BACKGROUND SERVICE WORKER  │    │
│  │  setup wizard   │   + stream    │  • Claude API client         │    │
│  │  review screens │               │  • profile/template store    │    │
│  │  PDF previews   │               │  • tailor/cover/answer logic │    │
│  └────────────────┘               │  • PDF renderer (offscreen)  │    │
│                                    └──────────────┬───────────────┘    │
│                                                   │ inject              │
│                                                   ▼                     │
│                                    ┌──────────────────────────────┐    │
│                                    │   CONTENT SCRIPTS (in page)  │    │
│                                    │  detect · scrape · read-form │    │
│                                    │  fill · attach files         │    │
│                                    └──────────────────────────────┘    │
│  Storage: chrome.storage.local                                         │
└────────────────────────────────────────────────────────────────────────┘
              │ https (BYO key)
              ▼
        ┌───────────────┐
        │  Anthropic API │
        └───────────────┘
```

---

## 4. One-time setup flow

```mermaid
flowchart TD
    A[Extension launched / panel opened] --> B[Step 1: API key]
    B -->|invalid| B2[Show error, retry]
    B2 --> B
    B -->|valid → store key| C[Step 2: Inputs once<br/>resume PDF + LinkedIn URL + GitHub URL]
    C -->|send PDF base64| D[Claude parse:<br/>① masterProfile JSON<br/>② designSpec]
    D --> E[Build resumeTemplate HTML/CSS<br/>from designSpec]
    E --> F[Step 3: Review & edit<br/>editable profile + live template preview]
    F -->|Save| G[Persist apiKey, masterProfile,<br/>resumeTemplate, links]
    G --> H[Ready → Main view]
```

ASCII:

```
 Launch / panel opened
        │
        ▼
   STEP 1: API key ──invalid──► retry
        │ valid → store
        ▼
   STEP 2: Inputs (once)
   • resume PDF
   • LinkedIn URL (stored as link)
   • GitHub URL  (stored as link)
        │ send PDF (base64) → Claude
        ▼
   PARSE (one Claude call, PDF in → JSON out):
   ① masterProfile {contact, summary, experience[],
        education[], skills[], projects[], certs[]}
   ② designSpec {columns, sectionOrder, fonts,
        sizes, accentColor, margins}
        ▼
   BUILD resumeTemplate (HTML/CSS) from designSpec
        ▼
   STEP 3: Review & edit
   • left: editable masterProfile
   • right: live template preview
        │ Save
        ▼
   persist { apiKey, masterProfile, resumeTemplate, links }
        ▼
   Ready → Main
```

---

## 5. Per-job application flow

```mermaid
flowchart TD
    A[User on job/apply page → opens panel] --> B{Detect application form?}
    B -->|not found| B2[No form detected — open the apply page]
    B -->|found| C[Scrape job description text]
    C --> D[User clicks 'Prepare application']
    D --> E1[1 Tailored resume TEXT ← Claude profile+JD<br/>→ inject into HTML template]
    D --> E2[2 Cover letter TEXT ← Claude profile+JD<br/>→ inject into letter template]
    D --> E3[3 Read form schema ← content script]
    E3 --> E4[4 Map fields:<br/>canonical from profile/links +<br/>AI answers for custom Qs w/ confidence]
    E1 --> S[Stage in panel for REVIEW]
    E2 --> S
    E4 --> S
    S --> R[REVIEW: editable text/fields +<br/>LIVE preview identical to PDF<br/>resume HTML + cover letter]
    R --> F{Looks right?}
    F -->|no, edit/regenerate| R
    F -->|yes| RENDER[Render final resume.pdf + cover.pdf<br/>from reviewed content]
    RENDER --> G[User clicks 'Fill page']
    G --> H[Content script: write values +<br/>attach resume.pdf / cover.pdf]
    H --> I[Panel shows FillReport]
    I --> J[User visually reviews page<br/>and CLICKS SUBMIT themselves]
```

ASCII:

```
 On job/apply page → open panel
        │
        ▼
   DETECT form (generic, any ATS) ──not found──► "open the apply page"
        │ found
        ▼
   SCRAPE job description
        │ user clicks "Prepare application"
        ▼
   GENERATE (parallel where possible):
   1) tailored resume TEXT ← Claude(profile+JD, length-aware)
        → inject into HTML template
   2) cover letter TEXT ← Claude(profile+JD)
        → inject into letter template
   3) read FORM SCHEMA ← content script
   4) MAP fields:
      • canonical (name,email,phone,city,state,country,links) ← profile
      • custom Qs ← Claude(field+JD+profile) → {answer, confidence}
        ▼
   REVIEW in panel (edit text, preview as PDF)
   • canonical values (auto) + AI answers, low-confidence flagged
   • resume: editable fields/sections  │ LIVE HTML preview
   • cover letter: editable body       │ (identical to final PDF)
   • edits update preview instantly; user can regenerate
        │ looks right → RENDER final resume.pdf + cover.pdf
        │ user clicks "Fill page"
        ▼
   FILL (content script):
   • write text/select/radio values
   • attach resume.pdf (+ cover.pdf)  → see §7
   • return FillReport {filled, failed, needsManual}
        ▼
   Panel shows report → user reviews page → USER CLICKS SUBMIT
```

---

## 6. Resume → PDF pipeline

```mermaid
flowchart TD
    P[masterProfile] --> C[Claude: rewrite summary+bullets for THIS JD,<br/>within template's length/section budget]
    JD[JD text] --> C
    C --> T[resumeTemplate HTML/CSS<br/>design locked at setup]
    T --> PV[LIVE HTML preview in panel<br/>identical to final PDF — user edits here]
    PV -->|edit/regenerate| PV
    PV -->|confirm| R[Render HTML → PDF<br/>offscreen document]
    R --> O[resume.pdf base64 → job artifact]
```

Key points:
- The tailoring prompt is **length-aware** — Claude is told each section's space
  budget so the generated text fits the locked design without overflowing.
- The **live preview is the same HTML the PDF is rendered from**, so the preview can
  never drift from the output. The user edits text/fields against this preview; the PDF
  is rendered only on confirm.
- Design stays constant across jobs; only the text changes.

---

## 6.5 Review UX (edit text, preview as PDF)

The user never edits a PDF directly. They edit **text/fields**, see a **live preview
that matches the PDF exactly**, and the PDF is rendered on confirm.

```
┌─────────────────────────────┬───────────────────────────────┐
│  EDIT (left)                │  LIVE PREVIEW (right)          │
│                             │                               │
│  Resume                     │   ┌─────────────────────┐     │
│   • summary  [editable]     │   │  rendered resume     │     │
│   • bullets  [editable]     │   │  (same HTML as PDF)  │     │
│   • sections reorder        │   └─────────────────────┘     │
│   [Regenerate from JD]      │                               │
│                             │   ┌─────────────────────┐     │
│  Cover letter               │   │  rendered letter     │     │
│   • body     [editable]     │   │  in letter template  │     │
│   [Regenerate from JD]      │   └─────────────────────┘     │
│                             │                               │
│  Form answers               │   low-confidence flagged ⚠    │
│   • per-field [editable]    │                               │
└─────────────────────────────┴───────────────────────────────┘
        │ user confirms → render resume.pdf + cover.pdf → Fill page
```

- **Resume / cover letter:** edited as text/HTML, previewed live (the preview *is* the
  render source). Optional final "view actual PDF" confirm step before filling.
- **Form answers:** editable per field; low-confidence answers flagged for attention.

---

## 7. File auto-attach (content-script decision tree)

```mermaid
flowchart TD
    A[Have resume.pdf bytes] --> B{Real input type=file?}
    B -->|yes| C[DataTransfer → input.files<br/>dispatch 'change']
    C --> C2{Accepted?}
    C2 -->|yes| DONE[Done]
    C2 -->|no| D
    B -->|no| D{Drag/drop zone?}
    D -->|yes| E[Synthetic 'drop' event w/ file]
    E --> E2{Accepted?}
    E2 -->|yes| DONE
    E2 -->|no| F
    D -->|no| F[FALLBACK: prompt user to click<br/>upload & pick resume.pdf]
```

Why the fallback exists: some ATSs only expose a button that opens the **native OS
file dialog**, which no extension/JS can drive. There, we hand off to the user (the
PDF is already generated/downloaded).

---

## 8. Data model

```
masterProfile {
  contact:    { name, email, phone, city, state, country }
  links:      { linkedin, github, website }
  summary:    string
  experience: [ { company, title, start, end, bullets[] } ]
  education:  [ { school, degree, field, start, end } ]
  skills:     string[]
  projects:   [ { name, description, link } ]
  certs:      string[]
}

designSpec {
  columns: 1 | 2
  sectionOrder: string[]
  fonts: { heading, body }
  sizes: { name, heading, body }
  accentColor: string
  margins: string
}

resumeTemplate  = HTML/CSS built from designSpec (editable, locked after review)

jobArtifact {
  jobUrl, jobTitle, jdText,
  resumePdf (base64), coverPdf (base64),
  fieldValues, createdAt
}
```

Everything persists in `chrome.storage.local`. The master profile is the single
source of truth; generation never invents facts not present in it.

---

## 9. Module layout (new — replaces old)

| Layer | Module | Responsibility |
|-------|--------|----------------|
| panel | `setup/` | API key → inputs → review wizard |
| panel | `apply/` | per-job prepare + review + fill UI |
| background | `claude/` | API client (text + PDF input, JSON out) |
| background | `profile-parser` | PDF → masterProfile + designSpec |
| background | `tailor` | JD-aware resume text + cover letter |
| background | `pdf-renderer` | HTML template → PDF (offscreen) |
| background | `form-mapper` | schema → canonical + AI answers |
| background | `store` | profile, template, links, artifacts |
| content | `detect` / `scrape` / `read-form` / `fill` / `attach` | page-side work |
| shared | `types` / `template` / `prompts` | contracts + HTML resume template |

---

## 10. Honest constraints & risks

- **PDF rendering in MV3** needs an **offscreen document** (service workers have no
  DOM). Planned for in `pdf-renderer`.
- **Auto-attach is best-effort.** Native-OS-dialog-only uploaders can't be driven by
  JS; we fall back to manual pick. Some sites also validate `event.isTrusted`.
- **Generic form reading is less predictable** than per-platform selectors. The
  review-before-submit model is the safety net.
- **Design fidelity** of the recreated template is a *close match*, not a pixel-perfect
  clone of the uploaded PDF.
- **Parse quality** depends on Claude reading the PDF well; the review step lets the
  user correct it.

---

## 10.5 Debug mode

A development/troubleshooting aid: a **toggleable verbose logging mode** where **every
log is printed to the Chrome DevTools console**.

```
   DEBUG flag (chrome.storage.local, default off)
        │  read at startup on every surface
        ▼
   ┌──────────────────────────────────────────────────────┐
   │  shared logger  log(scope, level, msg, data)          │
   │   • DEBUG on  → print ALL levels to console.*         │
   │   • DEBUG off → warnings/errors only (quiet)          │
   └──────────────────────────────────────────────────────┘
        │ used by every surface (each has its own console)
        ├─ Side panel        → DevTools of the side panel
        ├─ Background worker  → service-worker DevTools
        ├─ Content scripts    → the page's DevTools console
        └─ Offscreen renderer → offscreen DevTools
```

Details:
- **Single shared logger** used everywhere; output is `console.debug/info/warn/error`
  with a scope tag (e.g. `[bg]`, `[panel]`, `[content]`, `[claude]`, `[pdf]`).
- **What gets logged when on:** messages between panel/background, Claude requests &
  responses (sizes, model, timing; **redact the API key** and avoid dumping full PII),
  parsed profile/designSpec, extracted form schema, field mapping decisions and
  confidences, attach attempts and which path succeeded, PDF render timing, and all errors.
- **Toggle:** a setting in the panel (and/or a console one-liner). Persisted in
  `chrome.storage.local`; each surface reads it at startup, so it survives reloads.
- **Each surface logs to its own console** — Chrome separates DevTools per context
  (page, side panel, service worker, offscreen), so "the console" means the DevTools of
  whichever surface produced the log. Logs are tagged so they're easy to trace across them.
- **Builds on the existing `logger`** already in the codebase (`initDebugFromStorage`),
  extended to cover the new surfaces (offscreen renderer, content attach/fill).

---

## 10.6 UI / visual design

Approved interactive mockup: **`docs/ui-mockup.html`** (open in a browser; click the
top pills to switch screens). The real UI is built from this.

- **Form factor:** Chrome side panel, 400px wide.
- **Style:** Inter typography, **indigo accent `#5b5bf6`**, rounded cards (16px), soft
  shadows, status pills (`auto` / `AI` / `⚠ low-confidence` / `ok`).
- **Theme:** **light + dark, following the OS** via `prefers-color-scheme` (CSS custom
  properties swapped per scheme; no manual toggle required).
- **Screens:**
  1. Setup · API key (key-first on launch)
  2. Setup · Resume + LinkedIn/GitHub links
  3. Setup · Review profile + resume template preview
  4. Apply · Detect (form-detected banner + job summary + "Prepare")
  5. Apply · Review (live resume preview, editable cover letter, tagged form answers)
  6. Apply · Fill report (filled / attached / needs-manual)
  7. Settings + Debug (account, master profile, debug toggle + console sample)

---

## 11. Decomposition into sub-projects

This is too large for one spec. Suggested build order (each gets its own spec → plan →
implementation):

1. **Setup + master profile** *(foundation — everything depends on it)*
   API-key step, resume+links input, Claude parse → profile + designSpec, review/edit, persistence.
2. **Resume + cover-letter PDF pipeline**
   HTML/CSS template build, length-aware tailoring, offscreen render → PDF, previews.
3. **Generic form fill + file attach**
   Cross-ATS form detection, schema read, canonical + AI mapping, fill, best-effort attach + fallback.
4. **Per-job orchestration UI**
   Tie it together: detect → prepare → review → fill → report.

---

## 12. Next steps

- [ ] Write the spec for **Sub-project 1: Setup + master profile**.
- [ ] Plan and implement it.
- [ ] Proceed to sub-projects 2–4 in order.

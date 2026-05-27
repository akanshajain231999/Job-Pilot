# Sub-project 2 — Resume & Cover-Letter PDF Pipeline (Spec)

- **Date:** 2026-05-26
- **Status:** Spec (pre-plan)
- **Parent design:** `docs/2026-05-25-ai-job-application-architecture.md`
- **Depends on:** SP1 (master profile, designSpec, Claude client, storage, logger) — merged to `main`.
- **Build approach:** functionality first, **tests deferred** (no TDD).

---

## 1. Goal

Turn the stored master profile into a **per-job tailored resume PDF** and a **cover-letter
PDF**. The resume **mimics the user's existing LaTeX-style design** (serif, ruled small-caps
headings — see `sample-resume/AkanshaJainResume.pdf`), renders as **vector, ATS-parseable
text** (not an image), and is reviewed in-panel as **editable text with a live preview** before
the PDF is produced.

---

## 2. Locked decisions

| # | Decision | Choice |
|---|----------|--------|
| 1 | Look | **Mimic the user's LaTeX-style resume** (serif, small-caps ruled headings, icon contact line, nested bullets) |
| 2 | Source format | **HTML/CSS template** authored once; the panel preview *is* this HTML |
| 3 | PDF text | **Vector, selectable, ATS-parseable** — never a rasterized screenshot |
| 4 | Hosting | **Fully client-side**, no backend (consistent with SP1) |
| 5 | Tailoring | Per job, AI rewrites **text only** (summary, bullets, skill emphasis); structure/design fixed |
| 6 | Review | **Edit text → live HTML preview → render PDF on confirm** |

---

## 3. The template to mimic (from the sample resume)

- **Page:** US Letter, ~0.5–0.65in margins, single column body.
- **Type:** serif, Latin-Modern/Computer-Modern feel. Use an embeddable, licensable serif
  webfont that's metric-close (candidate: **Latin Modern Roman**, or **Tinos**/system serif as
  fallback). Body ~10pt, name ~22pt, section headings ~12–13pt small-caps.
- **Header (two columns):**
  - Left: **Name** (large bold), tagline (italic), "U.S. Work Authorized · Remote / Hybrid"
    (italic), phone.
  - Right (right-aligned, with icons): LinkedIn, GitHub, personal site, email. Links in an
    accent blue.
- **Section heading:** SMALL-CAPS with a full-width bottom rule.
- **Summary:** justified paragraph; bolded keywords.
- **Core Skills:** bulleted list, each `**Label**: detail`.
- **Experience entry:** company (bold) left / location right; role (italic) left / dates
  (italic) right; `◦` bullets; optional bold sub-label with `*` sub-bullets.
- **Section order:** Summary, Core Skills, Experience, Open-Source & Projects, Leadership &
  Mentoring, Certifications, Education, Selected Coursework. (Driven by `designSpec.sectionOrder`,
  defaulting to this.)
- **Footer:** "* Links in blue are hyperlinks".

A **cover-letter template** reuses the same header + serif type: date, greeting, 3–4 body
paragraphs, sign-off.

---

## 4. Rendering mechanism

**Requirement:** HTML/CSS preview + vector-text PDF, client-side, no scary permissions.

**Chosen approach (to confirm with a short spike at the start of the plan):**
Render the PDF with a **programmatic vector-text PDF library** (candidate: **pdfmake**, which
emits selectable text and supports embedded fonts) whose layout is authored to **mirror the HTML
preview template**. Because the layout is fixed and only the text changes per job, the preview
and the PDF are authored once to match and stay aligned.

- The shared `designSpec` + tailored content feed **both** the HTML preview and the PDF renderer.
- A small **fidelity spike** (Plan Task 1) renders the sample profile both ways and compares; if
  pdfmake can't hit the look acceptably, fall back to evaluating **jsPDF (programmatic text API)**.
- **Rejected for now:** `html2canvas`/screenshot approaches (produce image PDFs — not
  ATS-parseable); CDP `Page.printToPDF` (would give exact HTML fidelity + vector text, but
  requires the `debugger` permission and shows a debugging banner — too heavy for v1).

**Where it runs:** PDF generation runs in an **offscreen document** (service workers have no DOM;
font/layout work needs a document context). Manifest gains the `offscreen` permission.

---

## 5. Tailoring

- **Inputs:** master profile + job-description text (JD).
- **`tailorResume(profile, jd)`** → JSON: rewritten `summary`, per-role rewritten `bullets`,
  reordered/emphasized `skills`. **Length-aware**: the prompt is told each section's space budget
  so text fits one/two pages without overflow. Never invents facts; education/certs/projects pass
  through unless trivially reworded.
- **`writeCoverLetter(profile, jd)`** → letter body text (3–4 paragraphs).
- Uses the SP1 Claude client (`callClaudeJson` / `callClaude`).

---

## 6. Review UX (panel)

`document-review` view:
- **Left:** editable fields — summary, per-role bullets, skills, cover-letter body; "Regenerate
  from JD" per document.
- **Right:** **live HTML preview** of the resume (same markup the PDF mirrors) and the cover
  letter.
- Edits update the preview instantly. **"Render PDF"** produces `resume.pdf` + `cover.pdf` (base64
  artifacts) from the reviewed content; optional inline preview of the actual rendered PDF.

---

## 7. Data & storage

```ts
type JobArtifact = {
  jobUrl: string; jobTitle: string; jdText: string;
  tailored: { summary: string; experience: {/* role + bullets */}[]; skills: string[] };
  letterText: string;
  resumePdf: string;  // base64
  coverPdf: string;   // base64
  createdAt: string;
};
```
Stored under an `artifacts` list in `chrome.storage.local`, keyed/filterable by `jobUrl`.

---

## 8. Out of scope (later sub-projects)
- Form detection, field mapping, filling, and **attaching** these PDFs → SP3.
- Per-job orchestration UI (detect → prepare → review → fill) → SP4.
- General JD scraping from arbitrary pages → SP4. **Pulled forward in SP2:** a
  reliable, API-backed "Fetch JD" for **Greenhouse and Lever** URLs (their public
  JSON APIs), filling the JD box from a pasted posting URL. Other sites still paste
  manually until SP4's page scraping lands.

---

## 9. Acceptance criteria

1. Given the saved master profile + a pasted JD, the panel shows editable tailored content and a
   **live HTML preview** resembling the user's LaTeX-style resume.
2. Editing text updates the preview live.
3. "Render PDF" produces a resume PDF whose **text is selectable/searchable** (verify: open in a
   viewer and select text; copy yields real characters, not an image).
4. The rendered design is recognizably close to `sample-resume/AkanshaJainResume.pdf` (serif,
   ruled small-caps headings, two-column header, nested bullets).
5. A cover-letter PDF renders from the editable body.
6. Artifacts persist and can be re-opened.
7. Everything runs client-side; debug logs flow to the Chrome console when debug mode is on.

---

## 10. Open questions / spike outcomes to record
- **pdfmake fidelity** to the LaTeX look (esp. small-caps headings, justified text, serif font
  embedding). Decide pdfmake vs jsPDF after the Task 1 spike.
- **Font licensing/embedding** for a Latin-Modern-like serif in the bundle.
- **One vs two pages** length budgeting heuristic.

# Sub-project 1 — Setup + Master Profile (Spec)

- **Date:** 2026-05-26
- **Status:** Spec (pre-plan)
- **Parent design:** `docs/2026-05-25-ai-job-application-architecture.md`
- **Build approach:** functionality first, **tests deferred** to a later pass (no TDD).

---

## 1. Goal

Stand up the foundation of the rebuilt extension and deliver the **one-time setup**:
the user provides their API key, resume, and profile links; Claude parses the resume
into a structured **master profile** (+ a **designSpec** captured for later); the user
reviews/edits; everything persists. Everything downstream depends on this.

A working result = install the extension → open the side panel → complete the 3-step
setup → land on a (placeholder) Main view with the profile saved.

---

## 2. Scope

### In scope
- Project scaffolding rebuilt from clean slate: manifest, build, panel shell, messaging,
  storage, shared types, logger/debug mode.
- **Screen 1 — API key:** input, lightweight live validation, persist.
- **Screen 2 — Resume + links:** PDF upload (kept as base64), LinkedIn + GitHub URLs.
- **Claude parse:** PDF → `masterProfile` JSON + `designSpec` JSON (text fallback for
  non-PDF/paste).
- **Screen 3 — Review/edit:** editable master-profile fields; save.
- **Persistence:** `apiKey`, `masterProfile`, `designSpec`, `links` in
  `chrome.storage.local`.
- **Debug mode:** shared logger printing to the Chrome console across surfaces, toggle in
  a minimal Settings entry.
- Light + dark theme via `prefers-color-scheme`, indigo accent, per `docs/ui-mockup.html`.

### Out of scope (later sub-projects)
- Building the **HTML resume template** and rendering a **PDF / live preview** → SP2.
  *(SP1 only captures & stores `designSpec`; Screen 3 previews the structured data, not a
  rendered resume.)*
- Cover letter generation → SP2.
- Any form detection, scraping, field mapping, filling, or file attach → SP3.
- Per-job orchestration UI → SP4.

---

## 3. User flow

```
Launch → side panel opens
  │
  ▼
Screen 1 · API key ──invalid──► inline error, stay
  │ valid → store apiKey
  ▼
Screen 2 · Resume PDF + LinkedIn + GitHub
  │ "Parse with AI" → send PDF (base64) to Claude
  ▼  (loading state)
Claude → { masterProfile, designSpec }
  │ on failure → error + retry, or "enter manually"
  ▼
Screen 3 · Review & edit master profile
  │ Save → persist masterProfile + designSpec + links
  ▼
Main (placeholder view for now)
```

On subsequent launches: if `apiKey` + `masterProfile` exist → go straight to Main;
otherwise resume setup at the first incomplete step.

---

## 4. Data model

```ts
type MasterProfile = {
  contact: { name: string; email: string; phone: string;
             city: string; state: string; country: string };
  links:   { linkedin: string; github: string; website: string };
  summary: string;
  experience: { company: string; title: string; start: string; end: string;
                bullets: string[] }[];
  education:  { school: string; degree: string; field: string;
                start: string; end: string }[];
  skills: string[];
  projects: { name: string; description: string; link: string }[];
  certifications: string[];
};

type DesignSpec = {
  columns: 1 | 2;
  sectionOrder: string[];
  fonts: { heading: string; body: string };
  sizes: { name: number; heading: number; body: number };
  accentColor: string;     // hex sampled/estimated from the resume
  margins: string;         // e.g. "0.75in"
};
```

**Storage keys (`chrome.storage.local`):** `apiKey`, `masterProfile`, `designSpec`,
`links` (`{ linkedin, github }` — note `website` lives under `masterProfile.links`),
`debugMode`. `links` entered in Screen 2 seed `masterProfile.links.linkedin/github`.

---

## 5. Claude parse

- **Client:** rebuilt `anthropic-client` supporting both a plain text prompt **and** a
  PDF **document content block** (base64), plus a JSON-parsing helper. Retry/backoff on
  429/529. Header `anthropic-dangerous-direct-browser-access: true` (direct browser call).
- **Input:** the uploaded PDF as a base64 `document` block + an instruction prompt.
  Non-PDF/pasted resume → text prompt path.
- **Output:** one Claude call returns **strict JSON** with two top-level keys,
  `masterProfile` and `designSpec`, matching §4. Prompt rules:
  - Extract only what's present; **never invent** facts. Missing values → `""` / `[]`.
  - `designSpec` is a best-effort read of the resume's layout/typography.
- **Parsing:** strip code fences, `JSON.parse`; on malformed JSON → treat as parse
  failure (see §7).

---

## 6. Foundation rebuilt in this sub-project

| Piece | Notes |
|-------|-------|
| `manifest.json` | MV3, side panel, `storage`, `scripting`, `activeTab`, `tabs`; host `https://api.anthropic.com/*`. (Page-host perms added in SP3.) |
| build (`esbuild`) | reuse existing config; entry points for background + panel |
| `shared/logger` | runtime-toggleable, prints all levels to console when `debugMode` on; warn/error always; scope tags `[JobPilot][scope]`; `initDebugFromStorage` |
| `shared/types` | `MasterProfile`, `DesignSpec`, `Links`, message/event unions |
| `background/storage` | typed get/set wrapper over `chrome.storage.local` |
| `background/index` | message router + panel port; handlers for get/set profile, key, parse |
| `background/anthropic-client` | text + PDF document input, JSON helper, retry |
| `panel/app` | shell, routing (setup vs main), port wiring, theme |
| `panel/views/*` | the 3 setup screens + placeholder Main + minimal Settings (debug toggle) |

---

## 7. Validation, errors, edge cases

- **API key:** must look like `sk-ant-…`; lightweight live validation via a tiny Claude
  ping. On failure (401/network) → inline error, do not advance. Key stored only on success.
- **Resume required:** must upload a PDF (or paste ≥ N chars) before "Parse with AI".
- **Parse failure / malformed JSON:** show a non-blocking error with **Retry** and a
  **"fill manually"** path that opens Screen 3 with empty fields. Never dead-end setup.
- **Partial extraction:** missing fields are fine — Screen 3 shows them blank/editable.
- **Re-entry:** closing mid-setup resumes at the first incomplete step; re-parsing never
  silently overwrites edits the user already made on Screen 3.
- **Large/scanned PDF:** within Anthropic's PDF limits; scanned-image resumes may parse
  poorly — the review step is the safety net.
- **Privacy:** API key redacted from all logs; avoid dumping full PII at info level.

---

## 8. Acceptance criteria

1. Fresh install → side panel shows **Screen 1 (API key)**.
2. Invalid key is rejected with a clear message; valid key advances and persists.
3. Uploading the sample resume (`sample-resume/AkanshaJainResume.pdf`) and clicking
   "Parse with AI" yields a populated, editable master profile on Screen 3.
4. Edits on Screen 3 save; relaunching skips setup and shows Main with data intact.
5. `designSpec` is stored (even if unused yet).
6. Toggling **Debug mode** makes all logs appear in the relevant Chrome console; off = quiet.
7. UI matches the mockup's style and respects OS light/dark.

---

## 9. Open questions

- **API-key validation depth:** tiny live ping (costs a token) vs. format-only check,
  deferring real validation to first parse? *(Proposed: tiny live ping.)*
- **Paste-resume path in v1**, or PDF-upload only for now? *(Proposed: PDF-only for SP1;
  paste can come later.)*

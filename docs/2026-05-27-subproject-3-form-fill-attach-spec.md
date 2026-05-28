# Sub-project 3 — Generic Form Fill + File Attach (Spec)

- **Date:** 2026-05-27
- **Status:** Spec (pre-plan)
- **Parent design:** `docs/2026-05-25-ai-job-application-architecture.md`
- **Provisional plan:** `docs/2026-05-26-subproject-3-form-fill-attach-plan.md`
- **Depends on:** SP1 (master profile, Claude client, storage, logger) and SP2
  (resume/cover PDFs to attach) — both merged to `main`.
- **Build approach:** functionality first, **tests deferred** (no TDD). Reusable
  fixtures exist in `tests/fixtures/` (Greenhouse/Lever/Workday samples).

---

## 1. Goal

On a job **application page**, let the user fill the form from a single click in the
side panel: detect the form, read its fields, map them from the master profile
(deterministic) and Claude (custom questions, with confidence), **fill the page**, and
**attach the SP2 resume + cover PDFs** — then stop. The user reviews everything and
**submits manually**. SP3 is the headless engine (messages + content functions); the
unified review/orchestration UI is SP4.

---

## 2. Locked decisions

| # | Decision | Choice |
|---|----------|--------|
| 1 | Submit stance | **Fill + attach, user submits.** The extension never clicks submit/apply. |
| 2 | Permission model | **Per-site, requested at fill time** via `optional_host_permissions` + `activeTab`. No broad install-time grant. |
| 3 | v1 ATS targets | **Greenhouse + Lever** (verified against fixtures + live). Logic stays generic; others are best-effort. |
| 4 | AI answers | Claude answers **most** custom questions (work auth, experience, screening, "why this company") with a **confidence** score; low-confidence pre-filled but **flagged for review**. |
| 5 | Sensitive fields | **EEO/demographic + salary-expectation fields are detected and left blank** for the user — never AI-guessed. |
| 6 | Architecture | **Background-orchestrated, on-demand programmatic injection** of self-contained content functions. Nothing persists on the page. |
| 7 | Scope boundary | SP3 is **headless** (exposes `detectForm` / `fillPage` messages + a `FillReport`). The apply UI is SP4. |

---

## 3. Architecture & flow

The background service worker is the brain; the API key, profile, and Claude calls stay
there. Content code is **stateless, self-contained functions** injected on demand via
`chrome.scripting.executeScript({ func })` (no imports — required by the injection model).

```
Panel: "Fill this page" ─▶ background fill-coordinator:
  1. ensure per-site permission  (chrome.permissions.request for the tab's origin)
  2. inject detect()      ─▶ { isApplicationForm, formCount }
  3. inject readForm()    ─▶ FormSchema (fields + file inputs)
  4. mapFields(schema)    ─▶ ValueMap   (profile-deterministic + Claude AI answers)
  5. inject fill(ValueMap)─▶ FieldResult[]
  6. inject attach(pdfs)  ─▶ AttachResult[]
  7. assemble + return    ─▶ FillReport   (to panel; no submit)
```

Each injected step receives plain JSON args and returns plain JSON (so it serializes
across the `executeScript` boundary). Steps are independent: a failure in one field or
one attach path is recorded in the report, not fatal to the batch.

---

## 4. Components

```
src/shared/
  form-types.ts      FormFieldSchema, FormSchema, CanonicalField, ValueMap,
                     FieldResult, AttachResult, FillReport
  field-matchers.ts  deterministic label/name/autocomplete -> CanonicalField (+ profile value)
  answer-prompts.ts  Claude prompt: answer custom questions from profile + JD -> {answer, confidence}
src/content/         (each a single self-contained function, no imports)
  detect.ts          is this an application form? how many forms?
  read-form.ts       DOM -> FormSchema (inputs/selects/textareas/radio+checkbox groups, labels, required)
  fill.ts            write values into fields, dispatch proper events -> FieldResult[]
  attach.ts          attach a PDF via input/drop with fallback -> AttachResult
src/background/
  form-mapper.ts     FormSchema -> { canonical, aiAnswers, sensitive, unfillable } -> ValueMap
  fill-coordinator.ts orchestrate permission -> detect -> read -> map -> fill -> attach -> report
manifest.json        optional_host_permissions (per-site at fill time); keep activeTab + scripting
```

Boundaries: matchers and `read-form`/`fill`/`attach` are pure transforms verifiable
against fixtures; `form-mapper` is the only piece that calls Claude; `fill-coordinator`
is the only piece that touches `chrome.permissions`/`chrome.scripting`.

---

## 5. Data model

```ts
type FieldType = 'text' | 'email' | 'tel' | 'url' | 'textarea' | 'select'
               | 'radio' | 'checkbox' | 'date' | 'number' | 'file' | 'unknown';

type FormFieldSchema = {
  selector: string;          // stable selector to re-find the field at fill time
  label: string;             // best human label (for/aria-label/placeholder/nearby text)
  name: string;              // name/id/autocomplete attribute
  type: FieldType;
  options?: { value: string; label: string }[]; // select/radio
  required: boolean;
};

type FormSchema = {
  url: string;
  fields: FormFieldSchema[];
  fileInputs: { selector: string; label: string; accept: string }[];
};

type CanonicalField =
  | 'firstName' | 'lastName' | 'fullName' | 'email' | 'phone'
  | 'city' | 'state' | 'country' | 'location'
  | 'linkedin' | 'github' | 'website' | 'resume' | 'coverLetter';

type ValueEntry = {
  value: string;
  source: 'profile' | 'ai';
  confidence?: number;       // ai only, 0..1
  flagged?: 'review' | 'sensitive'; // review = low-confidence; sensitive = left blank
};
type ValueMap = Record<string /* selector */, ValueEntry>;

type FieldResult = { selector: string; label: string; status: 'filled' | 'skipped' | 'failed'; reason?: string };
type AttachResult = { kind: 'resume' | 'cover'; status: 'attached' | 'manual'; method?: 'input' | 'drop'; reason?: string };

type FillReport = {
  url: string;
  filled: FieldResult[];        // status==='filled'
  needsReview: FieldResult[];   // flagged review (low-confidence AI)
  sensitive: FieldResult[];     // EEO/salary left blank for the user
  unfillable: FieldResult[];    // unknown/unsupported
  attachments: AttachResult[];
};
```

---

## 6. Field mapping policy

- **Deterministic** — name, email, phone, location parts, LinkedIn/GitHub/website map
  straight from the master profile via `field-matchers` (label/name/`autocomplete`
  matching). `source:'profile'`.
- **AI-answered** — remaining custom/screening/free-text questions go to Claude with the
  profile + JD context, returning `{answer, confidence}` per field. `confidence < 0.7`
  ⇒ `flagged:'review'` (still pre-filled). Select/radio answers must be constrained to
  the field's `options`.
- **Sensitive** — fields matched as EEO/demographic (race, gender, veteran status,
  disability) or **salary expectation** are detected and **left blank**, bucketed as
  `flagged:'sensitive'`. Never AI-guessed.
- **File** — resume + cover inputs handled by the attach step (§7).
- **Unknown** — fields we can't classify go to `unfillable` in the report, left blank.

---

## 7. File attach decision tree

Attaching is best-effort and **always degrades to a clean manual fallback** — it never
silently fails or blocks the rest of the fill.

1. **Real `<input type=file>`** matching the resume/cover label: build a `File` from the
   base64 PDF, set it via a `DataTransfer` on `input.files`, dispatch `input`+`change`.
   Verify `input.files.length > 0` ⇒ `method:'input'`.
2. **Drop zone** (no usable file input): synthesize `dragenter`/`dragover`/`drop` with a
   `DataTransfer` carrying the file. Some sites reject synthetic events (`event.isTrusted
   === false`); if no file is registered after, fall through.
3. **Manual fallback**: report `status:'manual'` with the PDF made available for download,
   so the user attaches it by hand.

---

## 8. Permissions & no-submit guarantees

- **Permissions:** `optional_host_permissions` covers page access; at fill time the
  coordinator calls `chrome.permissions.request({ origins: [<tab origin>] })` (a user
  gesture from the panel). Denied ⇒ clear message, abort, nothing injected. `activeTab` +
  `scripting` remain for the injection itself.
- **No auto-submit:** content functions only read and write **input** elements. No code
  calls `.click()`/`.submit()` on forms or apply/submit buttons. This is an invariant, not
  a setting.
- **Resilience:** detection finding no form ⇒ inform the user, do nothing destructive.
  Per-field and per-attach failures are recorded in the `FillReport`, never abort the run.

---

## 9. Testing

- **Unit (deferred-but-fixture-backed):** `field-matchers` and `read-form` against
  `tests/fixtures/forms/` (Greenhouse/Lever HTML); `form-mapper` value bucketing with a
  stubbed Claude response.
- **Manual E2E (plan Task 8):** live Greenhouse + Lever postings — detect → fill →
  attach → inspect the report; explicitly exercise the **manual-attach fallback** on a
  field that rejects programmatic files.

---

## 10. Out of scope (→ SP4)

- Unified per-job review/orchestration UI (preview PDFs + edit answers + "Fill the page" +
  report screen) — SP4 builds this on SP3's messages.
- Auto-detection of forms on tab navigation and active-tab state push — SP4.
- JD scraping wiring into the apply flow — SP4 (SP2 already provides JD import).
- ATSs beyond Greenhouse/Lever as a tuned target (Workday/Ashby) — best-effort only in v1.

---

## 11. Acceptance criteria

1. On a live **Greenhouse** and a **Lever** application page, clicking "Fill this page"
   prompts for that site's permission, then fills name/email/phone/links/location from the
   master profile.
2. Custom/screening questions are pre-filled by Claude; low-confidence answers are clearly
   **flagged for review**; **EEO/demographic and salary fields are left blank** and listed
   as user-to-fill.
3. The resume + cover PDFs are **attached** via a real file input where present; otherwise
   the report cleanly says **"attach manually."**
4. A `FillReport` accurately lists filled / needs-review / sensitive / unfillable fields and
   attachment outcomes.
5. **Nothing is ever auto-submitted**; no submit/apply button is clicked.
6. Everything runs client-side; debug logs flow to the Chrome console when debug mode is on.

---

## 12. Open questions / spike outcomes to record

- **Selector stability:** which selector strategy survives between read and fill on
  React/SPA forms (id > name > nth-of-type fallback). Confirm during the read-form spike.
- **Drop-zone `isTrusted` rejections:** how often Greenhouse/Lever upload widgets reject
  synthetic drops — decide whether to even attempt step 2 or go straight to manual.
- **AI option-matching:** reliability of constraining Claude answers to select/radio
  options (exact value vs. fuzzy label match).
- **Permission UX:** confirm `chrome.permissions.request` from a side-panel click counts as
  a valid user gesture across Chrome versions ≥114.

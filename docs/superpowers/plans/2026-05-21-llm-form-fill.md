# LLM-Driven Form Fill — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Extend the existing Greenhouse auto-fill so Claude generates answers for every field the canonical mapper doesn't cover, using the user's resume + profile + personal website + JD. User reviews every proposed value (including required acknowledgement of unfillable fields like the resume PDF) before any DOM write.

**Architecture:** Three-pass flow: content script extracts a `FormSchema` of every field, SW builds the canonical value map, SW calls Claude once with the unmapped fields, panel renders a review screen with three blocks (canonical / LLM-generated / unfillable), then content script writes both canonical and LLM values to the DOM. Personal-website content is fetched at the time of each LLM call and included as additional prompt context.

**Tech Stack:** TypeScript, Chrome Extension MV3 (side panel + service worker + content scripts), Vitest + jsdom for tests, esbuild for bundling, Anthropic Messages API (Sonnet 4.6, non-streaming for the form-fill call).

**Spec:** `docs/specs/2026-05-21-llm-form-fill-design.md`

---

## Files touched

**Created:**
- `src/shared/field-matchers.ts` — canonical label/name/id regex matchers, extracted from `greenhouse-filler.ts`.
- `src/content/form-extractor.ts` — DOM read, returns `FormSchema`.
- `src/background/website-fetcher.ts` — fetch + HTML-to-text + truncate.
- `src/background/llm-answerer.ts` — orchestrates the unknown-field LLM call.
- `tests/field-matchers.test.ts`
- `tests/form-extractor.test.ts`
- `tests/website-fetcher.test.ts`
- `tests/llm-answerer.test.ts`
- `tests/fixtures/forms/greenhouse-extended.html` — form fixture with extras (textareas, custom selects, radios with options, file input).

**Modified:**
- `manifest.json` — add `optional_host_permissions`.
- `src/shared/types.ts` — new types; modify `FillReport`; add `Profile.personalWebsiteUrl`.
- `src/shared/prompts.ts` — accept optional `websiteText`; new `answerFormFieldsPrompt`.
- `src/shared/field-mapping.ts` — unchanged shape, just used.
- `src/content/greenhouse-filler.ts` — switch to shared matchers; new args shape with `byFieldId` + `acknowledgedSkips`; `source` on filled entries.
- `src/background/anthropic-client.ts` — add a JSON-returning helper.
- `src/background/fill-coordinator.ts` — add `stageFill`; modify `fillActiveTab` signature.
- `src/background/storage.ts` — `personalWebsiteUrl` field passthrough (no migration needed; `undefined` reads as null in the new type).
- `src/background/index.ts` — message router additions.
- `src/panel/views/onboarding.ts` — website URL field + permission request.
- `src/panel/views/settings.ts` — same field + re-request button.
- `src/panel/views/main.ts` — new review-screen sub-state with three blocks + acknowledge gate.
- `src/panel/styles.css` — styling for review blocks (low-confidence pill, acknowledge checkbox).
- `tests/greenhouse-filler.test.ts` — extend for new signature.
- `tests/field-mapping.test.ts` — regression guard, no shape change.
- `tests/prompts.test.ts` — assert website section interpolation.
- `MANUAL_TEST_PLAN.md` — add Test 9 entries.

---

## Task list

### Task 1: Add new types to `src/shared/types.ts`

**Files:**
- Modify: `src/shared/types.ts`

- [ ] **Step 1: Add `personalWebsiteUrl` to `Profile`**

In `src/shared/types.ts`, find the `Profile` type and add the field after `resumeMarkdown`:

```ts
export type Profile = {
  resumeMarkdown: string;
  personalWebsiteUrl: string | null;
  preferences: {
    targetRoles: string[];
    locations: string[];
    minSalary: number | null;
    mustHaves: string[];
    dealbreakers: string[];
  };
  contact: {
    name: string;
    email: string;
    phone: string | null;
    links: { label: string; url: string }[];
  };
};
```

- [ ] **Step 2: Add `FormFieldSchema`, `FormSchema`, `LlmAnswers`, `StagedFill`**

Append to `src/shared/types.ts`:

```ts
export type FormFieldSchema = {
  fieldId: string;
  label: string;
  type:
    | 'text' | 'email' | 'tel' | 'url' | 'number' | 'date'
    | 'textarea'
    | 'select' | 'radio' | 'checkbox'
    | 'file' | 'unknown';
  options?: string[];
  required: boolean;
};

export type FormSchema = FormFieldSchema[];

export type LlmAnswers = Record<string, {
  answer: string;
  confidence: 'high' | 'low';
  reasoning?: string;
}>;

export type StagedFill = {
  canonical: ValueMap;
  llmRows: {
    fieldId: string;
    label: string;
    answer: string;
    confidence: 'high' | 'low';
    type: FormFieldSchema['type'];
    options?: string[];
  }[];
  unfillable: {
    fieldId: string;
    label: string;
    reason: 'requires_upload' | 'captcha' | 'signature' | 'unknown_type';
  }[];
  // 'ok' = fetched + extracted; 'skipped' = URL null or origin permission missing;
  // 'failed' = fetch errored (network/CORS/4xx/5xx/timeout).
  websiteFetchStatus: 'ok' | 'skipped' | 'failed';
  llmStatus: 'ok' | 'failed';
};
```

- [ ] **Step 3: Modify `FillReport`**

Replace the existing `FillReport` definition:

```ts
export type FillReport = {
  filled: { fieldId: string; label: string; value: string; source: 'canonical' | 'llm' }[];
  failed: { fieldId: string; label: string; reason: 'unsupported_type' | 'option_not_found' }[];
  acknowledgedSkipped: { fieldId: string; label: string; reason: string }[];
};
```

(The old `FillReport` had `filled: { field, value }[]`, `skipped: …`, `needsUserAttention: …`. All replaced.)

- [ ] **Step 4: Run typecheck — expect failures in callers**

Run: `npm run typecheck`
Expected: errors in `greenhouse-filler.ts`, `fill-coordinator.ts`, `main.ts` (they reference the old `FillReport` shape and old `Profile`). These will be fixed in subsequent tasks.

- [ ] **Step 5: Commit (broken state — tests/types will be fixed in next tasks)**

```bash
git add src/shared/types.ts
git commit -m "feat(types): add FormSchema, LlmAnswers, StagedFill; rework FillReport; add Profile.personalWebsiteUrl"
```

---

### Task 2: Extract shared field-matchers from `greenhouse-filler.ts`

**Files:**
- Create: `src/shared/field-matchers.ts`
- Create: `tests/field-matchers.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/field-matchers.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { matchCanonical, MATCHERS } from '../src/shared/field-matchers';

describe('matchCanonical', () => {
  it('returns the canonical field for matching label', () => {
    expect(matchCanonical('First Name')).toBe('firstName');
    expect(matchCanonical('Last name')).toBe('lastName');
    expect(matchCanonical('Email Address')).toBe('email');
    expect(matchCanonical('LinkedIn URL')).toBe('linkedinUrl');
    expect(matchCanonical('Are you authorized to work in the US?')).toBe('workAuthorized');
  });

  it('returns null for unrecognized labels', () => {
    expect(matchCanonical('Favorite ice cream flavor')).toBeNull();
    expect(matchCanonical('')).toBeNull();
  });

  it('exports MATCHERS array with one entry per canonical field', () => {
    expect(MATCHERS.length).toBeGreaterThan(15);
    const fields = new Set(MATCHERS.map(m => m.field));
    expect(fields.has('firstName')).toBe(true);
    expect(fields.has('coverLetterText')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/field-matchers.test.ts`
Expected: FAIL with "Cannot find module '../src/shared/field-matchers'".

- [ ] **Step 3: Create `src/shared/field-matchers.ts`**

```ts
import type { CanonicalField } from './types';

export type LabelMatcher = { field: CanonicalField; patterns: RegExp[] };

export const MATCHERS: LabelMatcher[] = [
  { field: 'firstName',          patterns: [/first[\s_-]?name/i] },
  { field: 'lastName',           patterns: [/last[\s_-]?name|surname/i] },
  { field: 'preferredFirstName', patterns: [/preferred[\s_-]?(first[\s_-]?)?name/i] },
  { field: 'email',              patterns: [/e-?mail/i] },
  { field: 'phone',              patterns: [/phone|mobile/i] },
  { field: 'city',               patterns: [/^city$|current city/i] },
  { field: 'state',              patterns: [/^state$|province|region/i] },
  { field: 'country',            patterns: [/country/i] },
  { field: 'linkedinUrl',        patterns: [/linked.?in/i] },
  { field: 'githubUrl',          patterns: [/github/i] },
  { field: 'portfolioUrl',       patterns: [/portfolio|website|personal site/i] },
  { field: 'workAuthorized',     patterns: [/authori[sz]ed to work/i] },
  { field: 'requiresSponsorship',patterns: [/require.*sponsor/i] },
  { field: 'howDidYouHear',      patterns: [/how did you hear/i] },
  { field: 'eeoGender',          patterns: [/^gender/i] },
  { field: 'eeoRace',            patterns: [/race|ethnicity/i] },
  { field: 'eeoVeteran',         patterns: [/veteran/i] },
  { field: 'eeoDisability',      patterns: [/disab/i] },
  { field: 'coverLetterText',    patterns: [/cover letter/i] },
];

export function matchCanonical(text: string): CanonicalField | null {
  if (!text) return null;
  for (const m of MATCHERS) {
    if (m.patterns.some(p => p.test(text))) return m.field;
  }
  return null;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/field-matchers.test.ts`
Expected: PASS, 3 tests.

- [ ] **Step 5: Commit**

```bash
git add src/shared/field-matchers.ts tests/field-matchers.test.ts
git commit -m "feat(shared): extract canonical field matchers into shared module"
```

---

### Task 3: Update `greenhouse-filler.ts` to new signature

**Files:**
- Modify: `src/content/greenhouse-filler.ts`
- Modify: `tests/greenhouse-filler.test.ts`
- Modify: `tests/fixtures/forms/greenhouse-application.html` (extend with a radio group and a file input if not already present)

- [ ] **Step 1: Inspect the existing fixture**

Run: `cat tests/fixtures/forms/greenhouse-application.html`
If the fixture lacks a radio group with `name="auth_radio"` and a file input with `name="resume"`, append the following inside the `<form>` (before `</form>`):

```html
<fieldset>
  <legend>Are you authorized to work in the US?</legend>
  <label><input type="radio" name="auth_radio" value="yes"> Yes</label>
  <label><input type="radio" name="auth_radio" value="no"> No</label>
</fieldset>
<label for="resume">Resume</label>
<input type="file" id="resume" name="resume" />
<input type="text" id="years_python" name="years_python" required />
<label for="years_python">How many years of Python experience?</label>
```

- [ ] **Step 2: Write the failing test for the new signature**

Replace the body of `tests/greenhouse-filler.test.ts` with:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { fillGreenhouse } from '../src/content/greenhouse-filler';
import type { ValueMap } from '../src/shared/types';

function loadForm(): Document {
  const html = readFileSync('tests/fixtures/forms/greenhouse-application.html', 'utf8');
  return new JSDOM(html, { url: 'https://boards.greenhouse.io/acme/jobs/12345' }).window.document;
}

const canonical: ValueMap = {
  firstName: 'Samuel',
  lastName: 'Public',
  email: 'sam@example.com',
  phone: '+1-555-0100',
  linkedinUrl: 'https://linkedin.com/in/sam',
  coverLetterText: 'Dear team...',
  eeoGender: 'Decline to self-identify',
};

describe('fillGreenhouse', () => {
  it('fills canonical text inputs and tags source=canonical', () => {
    const doc = loadForm();
    const report = fillGreenhouse({ canonical, byFieldId: {}, acknowledgedSkips: [] }, doc);
    expect((doc.getElementById('first_name') as HTMLInputElement).value).toBe('Samuel');
    expect((doc.getElementById('email') as HTMLInputElement).value).toBe('sam@example.com');
    const firstNameRow = report.filled.find(f => f.fieldId === 'first_name');
    expect(firstNameRow?.source).toBe('canonical');
  });

  it('fills byFieldId values and tags source=llm', () => {
    const doc = loadForm();
    const report = fillGreenhouse(
      { canonical, byFieldId: { years_python: '5' }, acknowledgedSkips: [] },
      doc,
    );
    expect((doc.getElementById('years_python') as HTMLInputElement).value).toBe('5');
    const row = report.filled.find(f => f.fieldId === 'years_python');
    expect(row?.source).toBe('llm');
  });

  it('records acknowledged file input as acknowledgedSkipped, not failed', () => {
    const doc = loadForm();
    const report = fillGreenhouse(
      { canonical, byFieldId: {}, acknowledgedSkips: ['resume'] },
      doc,
    );
    expect(report.acknowledgedSkipped.some(r => r.fieldId === 'resume')).toBe(true);
    expect(report.failed.some(r => r.fieldId === 'resume')).toBe(false);
  });

  it('selects matching radio by label', () => {
    const doc = loadForm();
    fillGreenhouse(
      { canonical, byFieldId: { auth_radio: 'Yes' }, acknowledgedSkips: [] },
      doc,
    );
    const yes = doc.querySelector<HTMLInputElement>('input[name="auth_radio"][value="yes"]');
    expect(yes?.checked).toBe(true);
  });

  it('reports failed when select option not found', () => {
    const doc = loadForm();
    const report = fillGreenhouse(
      { canonical, byFieldId: { gender: 'Not an option' }, acknowledgedSkips: [] },
      doc,
    );
    expect(report.failed.some(r => r.fieldId === 'gender' && r.reason === 'option_not_found')).toBe(true);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/greenhouse-filler.test.ts`
Expected: FAIL — old signature mismatch.

- [ ] **Step 4: Rewrite `src/content/greenhouse-filler.ts`**

Replace the entire file contents with:

```ts
import type { ValueMap, FillReport, CanonicalField } from '../shared/types';

export type FillGreenhouseArgs = {
  canonical: ValueMap;
  byFieldId: Record<string, string>;
  acknowledgedSkips: string[];
};

export function fillGreenhouse(args: FillGreenhouseArgs, doc: Document = document): FillReport {
  // Self-contained: all helpers nested so chrome.scripting.executeScript can serialize.
  const MATCHERS: { field: CanonicalField; patterns: RegExp[] }[] = [
    { field: 'firstName',          patterns: [/first[\s_-]?name/i] },
    { field: 'lastName',           patterns: [/last[\s_-]?name|surname/i] },
    { field: 'preferredFirstName', patterns: [/preferred[\s_-]?(first[\s_-]?)?name/i] },
    { field: 'email',              patterns: [/e-?mail/i] },
    { field: 'phone',              patterns: [/phone|mobile/i] },
    { field: 'city',               patterns: [/^city$|current city/i] },
    { field: 'state',              patterns: [/^state$|province|region/i] },
    { field: 'country',            patterns: [/country/i] },
    { field: 'linkedinUrl',        patterns: [/linked.?in/i] },
    { field: 'githubUrl',          patterns: [/github/i] },
    { field: 'portfolioUrl',       patterns: [/portfolio|website|personal site/i] },
    { field: 'workAuthorized',     patterns: [/authori[sz]ed to work/i] },
    { field: 'requiresSponsorship',patterns: [/require.*sponsor/i] },
    { field: 'howDidYouHear',      patterns: [/how did you hear/i] },
    { field: 'eeoGender',          patterns: [/^gender/i] },
    { field: 'eeoRace',            patterns: [/race|ethnicity/i] },
    { field: 'eeoVeteran',         patterns: [/veteran/i] },
    { field: 'eeoDisability',      patterns: [/disab/i] },
    { field: 'coverLetterText',    patterns: [/cover letter/i] },
  ];

  function matchCanonical(text: string): CanonicalField | null {
    if (!text) return null;
    for (const m of MATCHERS) if (m.patterns.some(p => p.test(text))) return m.field;
    return null;
  }

  function getLabelText(el: Element): string {
    if (el.id) {
      const lbl = doc.querySelector(`label[for="${el.id}"]`);
      if (lbl?.textContent) return lbl.textContent.trim();
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.textContent) return parentLabel.textContent.trim();
    const legend = el.closest('fieldset')?.querySelector('legend');
    if (legend?.textContent) return legend.textContent.trim();
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();
    return '';
  }

  function fieldIdOf(el: HTMLElement, index: number): string {
    return el.id || (el as HTMLInputElement).name || `apr-field-${index}`;
  }

  function setText(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    el.value = value;
  }

  function setSelect(el: HTMLSelectElement, value: string): boolean {
    const opt = Array.from(el.options).find(
      o => o.value === value
        || o.textContent?.trim().toLowerCase() === value.toLowerCase()
        || o.value.toLowerCase() === value.toLowerCase(),
    );
    if (!opt) return false;
    el.value = opt.value;
    return true;
  }

  function setRadioGroup(name: string, value: string): boolean {
    const radios = Array.from(doc.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`));
    for (const r of radios) {
      const lbl = r.closest('label')?.textContent?.trim()
        ?? doc.querySelector(`label[for="${r.id}"]`)?.textContent?.trim()
        ?? r.value;
      if ((lbl ?? '').toLowerCase() === value.toLowerCase() || r.value.toLowerCase() === value.toLowerCase()) {
        r.checked = true;
        r.dispatchEvent(new (doc.defaultView ?? window).Event('input', { bubbles: true }));
        r.dispatchEvent(new (doc.defaultView ?? window).Event('change', { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  function dispatchEvents(el: Element): void {
    const win = doc.defaultView ?? window;
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
  }

  function findApplicationForm(): Element | null {
    const legacy = doc.querySelector('#application_form, form[action*="apply"]');
    if (legacy) return legacy;
    const modern = doc.querySelector('#application-form, .application--form');
    if (modern) return modern.closest('form') ?? modern;
    const ghLegacyInput = doc.querySelector('input[name^="job_application["]');
    if (ghLegacyInput?.closest('form')) return ghLegacyInput.closest('form');
    const firstNameInput = doc.querySelector('input[id="first_name"], input[autocomplete="given-name"]');
    if (firstNameInput?.closest('form')) return firstNameInput.closest('form');
    for (const f of doc.querySelectorAll('form')) {
      const hasFirst = f.querySelector('input[name="first_name"], input[id="first_name"]');
      const hasEmail = f.querySelector('input[type="email"], input[name="email"], input[id="email"]');
      if (hasFirst || hasEmail) return f;
    }
    return doc.querySelector('form');
  }

  const filled: FillReport['filled'] = [];
  const failed: FillReport['failed'] = [];
  const acknowledgedSkipped: FillReport['acknowledgedSkipped'] = [];

  const form = findApplicationForm();
  if (!form) return { filled, failed, acknowledgedSkipped };

  // Track which radio groups we've already filled to avoid double-processing.
  const handledRadioGroups = new Set<string>();
  const fields = Array.from(form.querySelectorAll<HTMLElement>('input, textarea, select'));

  fields.forEach((el, index) => {
    const tag = el.tagName;
    const type = (el as HTMLInputElement).type;
    if (tag === 'INPUT' && (type === 'hidden' || type === 'submit' || type === 'button')) return;

    const fieldId = fieldIdOf(el, index);
    const label = getLabelText(el);

    // File input: always unfillable. Must be acknowledged.
    if (tag === 'INPUT' && type === 'file') {
      if (args.acknowledgedSkips.includes(fieldId)) {
        acknowledgedSkipped.push({ fieldId, label, reason: 'requires_upload' });
      }
      return;
    }

    // Radio group: handle once per name.
    if (tag === 'INPUT' && type === 'radio') {
      const name = (el as HTMLInputElement).name;
      if (handledRadioGroups.has(name)) return;
      handledRadioGroups.add(name);
      const groupFieldId = name || fieldId;
      const llmAns = args.byFieldId[groupFieldId];
      if (llmAns !== undefined) {
        if (setRadioGroup(name, llmAns)) {
          filled.push({ fieldId: groupFieldId, label, value: llmAns, source: 'llm' });
        } else {
          failed.push({ fieldId: groupFieldId, label, reason: 'option_not_found' });
        }
      }
      return;
    }

    // Single checkbox (boolean): treat by canonical only — LLM won't typically target.
    if (tag === 'INPUT' && type === 'checkbox') {
      // Skip for v1.1; the LLM-answerer marks these as 'unknown_type' upstream.
      return;
    }

    // Canonical path first.
    const canonical = matchCanonical(label) ?? matchCanonical((el as HTMLInputElement).name) ?? matchCanonical(el.id);
    if (canonical && args.canonical[canonical] !== undefined) {
      const value = args.canonical[canonical]!;
      if (tag === 'SELECT') {
        if (setSelect(el as HTMLSelectElement, value)) {
          dispatchEvents(el);
          filled.push({ fieldId, label, value, source: 'canonical' });
        } else {
          failed.push({ fieldId, label, reason: 'option_not_found' });
        }
      } else {
        setText(el as HTMLInputElement | HTMLTextAreaElement, value);
        dispatchEvents(el);
        filled.push({ fieldId, label, value, source: 'canonical' });
      }
      return;
    }

    // LLM-by-fieldId path.
    const llmAns = args.byFieldId[fieldId];
    if (llmAns !== undefined) {
      if (tag === 'SELECT') {
        if (setSelect(el as HTMLSelectElement, llmAns)) {
          dispatchEvents(el);
          filled.push({ fieldId, label, value: llmAns, source: 'llm' });
        } else {
          failed.push({ fieldId, label, reason: 'option_not_found' });
        }
      } else {
        setText(el as HTMLInputElement | HTMLTextAreaElement, llmAns);
        dispatchEvents(el);
        filled.push({ fieldId, label, value: llmAns, source: 'llm' });
      }
      return;
    }
  });

  return { filled, failed, acknowledgedSkipped };
}
```

(Note: the matchers are duplicated inside the function for `executeScript` serialization. The shared module from Task 2 is used by `llm-answerer` in the SW context where serialization isn't required.)

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run tests/greenhouse-filler.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 6: Run typecheck**

Run: `npm run typecheck`
Expected: `fill-coordinator.ts`, `main.ts`, `background/index.ts` still error (they call the old signatures). Those are fixed in later tasks. The filler module itself should pass.

- [ ] **Step 7: Commit**

```bash
git add src/content/greenhouse-filler.ts tests/greenhouse-filler.test.ts tests/fixtures/forms/greenhouse-application.html
git commit -m "feat(filler): new signature with byFieldId, acknowledgedSkips, source tagging"
```

---

### Task 4: Create `form-extractor` content script

**Files:**
- Create: `src/content/form-extractor.ts`
- Create: `tests/form-extractor.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/form-extractor.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { extractFormSchema } from '../src/content/form-extractor';

function loadForm(): Document {
  const html = readFileSync('tests/fixtures/forms/greenhouse-application.html', 'utf8');
  return new JSDOM(html, { url: 'https://boards.greenhouse.io/acme/jobs/12345' }).window.document;
}

describe('extractFormSchema', () => {
  it('extracts text input with label', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const firstName = schema.find(f => f.fieldId === 'first_name');
    expect(firstName).toBeDefined();
    expect(firstName?.label).toMatch(/first name/i);
    expect(firstName?.type).toBe('text');
  });

  it('marks file input with type=file', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const resume = schema.find(f => f.fieldId === 'resume');
    expect(resume?.type).toBe('file');
  });

  it('collects options for select fields', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const gender = schema.find(f => f.fieldId === 'gender');
    expect(gender?.type).toBe('select');
    expect(gender?.options?.length).toBeGreaterThan(0);
  });

  it('groups radio buttons into a single field with options', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const auth = schema.find(f => f.fieldId === 'auth_radio');
    expect(auth?.type).toBe('radio');
    expect(auth?.options).toEqual(expect.arrayContaining(['Yes', 'No']));
  });

  it('marks required fields', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const yearsPython = schema.find(f => f.fieldId === 'years_python');
    expect(yearsPython?.required).toBe(true);
  });

  it('skips hidden and submit inputs', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    expect(schema.some(f => f.type === 'unknown' && f.label === '')).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/form-extractor.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/content/form-extractor.ts`**

```ts
import type { FormSchema, FormFieldSchema } from '../shared/types';

export function extractFormSchema(doc: Document = document): FormSchema {
  // Self-contained for chrome.scripting.executeScript serialization.

  function getLabelText(el: Element): string {
    if (el.id) {
      const lbl = doc.querySelector(`label[for="${el.id}"]`);
      if (lbl?.textContent) return lbl.textContent.trim();
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.textContent) return parentLabel.textContent.replace(el.textContent ?? '', '').trim();
    const legend = el.closest('fieldset')?.querySelector('legend');
    if (legend?.textContent) return legend.textContent.trim();
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const ref = doc.getElementById(labelledBy);
      if (ref?.textContent) return ref.textContent.trim();
    }
    return '';
  }

  function findApplicationForm(): Element | null {
    const legacy = doc.querySelector('#application_form, form[action*="apply"]');
    if (legacy) return legacy;
    const modern = doc.querySelector('#application-form, .application--form');
    if (modern) return modern.closest('form') ?? modern;
    const ghLegacyInput = doc.querySelector('input[name^="job_application["]');
    if (ghLegacyInput?.closest('form')) return ghLegacyInput.closest('form');
    const firstNameInput = doc.querySelector('input[id="first_name"], input[autocomplete="given-name"]');
    if (firstNameInput?.closest('form')) return firstNameInput.closest('form');
    for (const f of doc.querySelectorAll('form')) {
      const hasFirst = f.querySelector('input[name="first_name"], input[id="first_name"]');
      const hasEmail = f.querySelector('input[type="email"], input[name="email"], input[id="email"]');
      if (hasFirst || hasEmail) return f;
    }
    return doc.querySelector('form');
  }

  function classifyInputType(el: HTMLInputElement): FormFieldSchema['type'] {
    switch (el.type) {
      case 'text': case 'search': return 'text';
      case 'email': return 'email';
      case 'tel': return 'tel';
      case 'url': return 'url';
      case 'number': return 'number';
      case 'date': case 'datetime-local': case 'month': case 'week': return 'date';
      case 'file': return 'file';
      default: return 'unknown';
    }
  }

  const schema: FormSchema = [];
  const form = findApplicationForm();
  if (!form) return schema;

  const handledRadioGroups = new Set<string>();
  const fields = Array.from(form.querySelectorAll<HTMLElement>('input, textarea, select'));

  fields.forEach((el, index) => {
    const tag = el.tagName;
    const inputType = (el as HTMLInputElement).type;

    if (tag === 'INPUT' && (inputType === 'hidden' || inputType === 'submit' || inputType === 'button')) return;

    if (tag === 'INPUT' && inputType === 'radio') {
      const name = (el as HTMLInputElement).name;
      if (handledRadioGroups.has(name)) return;
      handledRadioGroups.add(name);
      const groupEls = Array.from(form.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`));
      const options = groupEls.map(r => {
        const lbl = r.closest('label')?.textContent?.replace(r.textContent ?? '', '').trim()
          ?? doc.querySelector(`label[for="${r.id}"]`)?.textContent?.trim()
          ?? r.value;
        return (lbl ?? '').trim();
      }).filter(Boolean);
      const groupLabel = el.closest('fieldset')?.querySelector('legend')?.textContent?.trim() ?? '';
      const required = groupEls.some(r => r.hasAttribute('required') || r.getAttribute('aria-required') === 'true');
      schema.push({
        fieldId: name || `apr-field-${index}`,
        label: groupLabel,
        type: 'radio',
        options,
        required,
      });
      return;
    }

    const fieldId = el.id || (el as HTMLInputElement).name || `apr-field-${index}`;
    const label = getLabelText(el);
    const required = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';

    if (tag === 'TEXTAREA') {
      schema.push({ fieldId, label, type: 'textarea', required });
      return;
    }

    if (tag === 'SELECT') {
      const options = Array.from((el as HTMLSelectElement).options)
        .map(o => o.textContent?.trim() ?? o.value)
        .filter(Boolean);
      schema.push({ fieldId, label, type: 'select', options, required });
      return;
    }

    if (tag === 'INPUT') {
      const t = classifyInputType(el as HTMLInputElement);
      if (inputType === 'checkbox') {
        schema.push({ fieldId, label, type: 'checkbox', required });
        return;
      }
      schema.push({ fieldId, label, type: t, required });
      return;
    }
  });

  return schema;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/form-extractor.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/content/form-extractor.ts tests/form-extractor.test.ts
git commit -m "feat(content): add form-extractor returning FormSchema"
```

---

### Task 5: Create `website-fetcher`

**Files:**
- Create: `src/background/website-fetcher.ts`
- Create: `tests/website-fetcher.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/website-fetcher.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchWebsiteContent } from '../src/background/website-fetcher';

const FETCH = vi.fn();
beforeEach(() => {
  FETCH.mockReset();
  // @ts-expect-error override global fetch
  global.fetch = FETCH;
});

describe('fetchWebsiteContent', () => {
  it('returns empty string for null url', async () => {
    const out = await fetchWebsiteContent(null);
    expect(out).toBe('');
  });

  it('strips <script> and <style>, prefers <main>', async () => {
    FETCH.mockResolvedValue({
      ok: true,
      text: async () =>
        `<html><head><style>body{}</style><script>x=1</script></head>
         <body><main>Hello world from main.</main><div>Sidebar</div></body></html>`,
    });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toContain('Hello world from main.');
    expect(out).not.toContain('x=1');
    expect(out).not.toContain('body{}');
    expect(out).not.toContain('Sidebar');
  });

  it('falls back to <body> when no <main>', async () => {
    FETCH.mockResolvedValue({
      ok: true,
      text: async () => '<html><body><p>Just body</p></body></html>',
    });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toContain('Just body');
  });

  it('truncates to 3000 chars', async () => {
    const big = 'a'.repeat(10000);
    FETCH.mockResolvedValue({
      ok: true,
      text: async () => `<html><body>${big}</body></html>`,
    });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out.length).toBeLessThanOrEqual(3000);
  });

  it('returns empty string on network error', async () => {
    FETCH.mockRejectedValue(new Error('boom'));
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toBe('');
  });

  it('returns empty string on non-ok response', async () => {
    FETCH.mockResolvedValue({ ok: false, status: 404, text: async () => '' });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toBe('');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/website-fetcher.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/background/website-fetcher.ts`**

```ts
const MAX_CHARS = 3000;
const TIMEOUT_MS = 500;

export async function fetchWebsiteContent(url: string | null): Promise<string> {
  if (!url) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return '';
    const html = await res.text();
    return extractText(html);
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function extractText(html: string): string {
  // Strip scripts and styles first.
  let cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');

  // Prefer <main>...</main> if present.
  const mainMatch = cleaned.match(/<main[\s\S]*?<\/main>/i);
  const source = mainMatch ? mainMatch[0] : cleaned;

  // Strip remaining tags, decode entities minimally, normalize whitespace.
  const text = source
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

  return text.slice(0, MAX_CHARS);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/website-fetcher.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/background/website-fetcher.ts tests/website-fetcher.test.ts
git commit -m "feat(background): add website-fetcher with HTML-to-text + timeout"
```

---

### Task 6: Update `anthropic-client` with JSON helper

**Files:**
- Modify: `src/background/anthropic-client.ts`
- Modify: `tests/anthropic-client.test.ts` (extend)

- [ ] **Step 1: Add a failing test for `callClaudeJson`**

Append to `tests/anthropic-client.test.ts`:

```ts
import { callClaudeJson } from '../src/background/anthropic-client';

describe('callClaudeJson', () => {
  it('parses a JSON response', async () => {
    // @ts-expect-error
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: '{"a": 1}' }] }),
    });
    const out = await callClaudeJson({ apiKey: 'sk-x', model: 'claude-sonnet-4-6', prompt: 'hi' });
    expect(out).toEqual({ a: 1 });
  });

  it('strips markdown code fences before parsing', async () => {
    // @ts-expect-error
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: '```json\n{"a": 2}\n```' }] }),
    });
    const out = await callClaudeJson({ apiKey: 'sk-x', model: 'claude-sonnet-4-6', prompt: 'hi' });
    expect(out).toEqual({ a: 2 });
  });

  it('returns null on unparseable response', async () => {
    // @ts-expect-error
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: 'not json at all' }] }),
    });
    const out = await callClaudeJson({ apiKey: 'sk-x', model: 'claude-sonnet-4-6', prompt: 'hi' });
    expect(out).toBeNull();
  });
});
```

(Make sure `import { describe, it, expect, vi } from 'vitest';` is already at the top.)

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/anthropic-client.test.ts`
Expected: FAIL — `callClaudeJson` not exported.

- [ ] **Step 3: Add `callClaudeJson` to `src/background/anthropic-client.ts`**

Append to the file:

```ts
export async function callClaudeJson<T = unknown>(args: CallClaudeArgs): Promise<T | null> {
  const text = await callClaude(args);
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(stripped) as T;
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/anthropic-client.test.ts`
Expected: PASS (3 new + existing).

- [ ] **Step 5: Commit**

```bash
git add src/background/anthropic-client.ts tests/anthropic-client.test.ts
git commit -m "feat(anthropic): add callClaudeJson helper with code-fence stripping"
```

---

### Task 7: Update `prompts.ts` to support website + add `answerFormFieldsPrompt`

**Files:**
- Modify: `src/shared/prompts.ts`
- Modify: `tests/prompts.test.ts`

- [ ] **Step 1: Write failing tests for new prompt behavior**

Replace `tests/prompts.test.ts` contents with:

```ts
import { describe, it, expect } from 'vitest';
import { tailorResumePrompt, coverLetterPrompt, answerFormFieldsPrompt } from '../src/shared/prompts';
import type { Profile, JobPosting, FormSchema, ApplicationData } from '../src/shared/types';

const profile: Profile = {
  resumeMarkdown: '# Resume of Sam',
  personalWebsiteUrl: 'https://example.com',
  preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
  contact: { name: 'Sam', email: 'sam@example.com', phone: null, links: [] },
};

const jd: JobPosting = {
  url: 'https://job-boards.greenhouse.io/x/y',
  title: 'Engineer',
  jdText: 'We are hiring.',
  scrapedAt: '2026-05-21T00:00:00Z',
};

const appData: ApplicationData = {
  legalFirstName: 'Samuel', legalLastName: 'Public',
  city: 'SF', state: 'CA', country: 'United States',
  workAuthorized: true, requiresSponsorship: false,
  howDidYouHear: 'Other',
  eeo: { gender: 'Decline to self-identify', race: 'Decline to self-identify', veteran: 'I do not wish to answer', disability: 'I do not wish to answer' },
  customAnswers: {},
};

describe('tailorResumePrompt', () => {
  it('omits PERSONAL WEBSITE section when websiteText is empty', () => {
    const p = tailorResumePrompt(profile, jd, '');
    expect(p).not.toMatch(/PERSONAL WEBSITE/);
  });
  it('includes PERSONAL WEBSITE section when provided', () => {
    const p = tailorResumePrompt(profile, jd, 'website content here');
    expect(p).toMatch(/PERSONAL WEBSITE/);
    expect(p).toMatch(/website content here/);
  });
});

describe('coverLetterPrompt', () => {
  it('includes website section when provided', () => {
    const p = coverLetterPrompt(profile, null, jd, 'web text');
    expect(p).toMatch(/PERSONAL WEBSITE/);
    expect(p).toMatch(/web text/);
  });
});

describe('answerFormFieldsPrompt', () => {
  const schema: FormSchema = [
    { fieldId: 'years_python', label: 'Years of Python', type: 'number', required: true },
    { fieldId: 'why', label: 'Why this role?', type: 'textarea', required: true },
  ];

  it('includes profile + resume + JD + fields JSON', () => {
    const p = answerFormFieldsPrompt({
      profile, appData, jd,
      resumeMarkdown: '# Resume',
      tailoredResumeMarkdown: null,
      websiteText: '',
      fields: schema,
    });
    expect(p).toMatch(/APPLICANT PROFILE/);
    expect(p).toMatch(/RESUME/);
    expect(p).toMatch(/JOB DESCRIPTION/);
    expect(p).toMatch(/FORM FIELDS TO ANSWER/);
    expect(p).toMatch(/years_python/);
    expect(p).toMatch(/why/);
  });

  it('truncates JD to 4000 chars', () => {
    const longJd = { ...jd, jdText: 'x'.repeat(8000) };
    const p = answerFormFieldsPrompt({
      profile, appData, jd: longJd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '', fields: schema,
    });
    const after = p.split('JOB DESCRIPTION')[1] ?? '';
    const before = after.split('FORM FIELDS TO ANSWER')[0] ?? '';
    expect(before.length).toBeLessThan(4500);
  });

  it('prefers tailored resume when provided', () => {
    const p = answerFormFieldsPrompt({
      profile, appData, jd,
      resumeMarkdown: '# Original',
      tailoredResumeMarkdown: '# Tailored',
      websiteText: '', fields: schema,
    });
    expect(p).toMatch(/# Tailored/);
    expect(p).not.toMatch(/# Original/);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/prompts.test.ts`
Expected: FAIL — `answerFormFieldsPrompt` not exported; `tailorResumePrompt` doesn't take a third arg; `Profile.personalWebsiteUrl` may also cause type errors in test fixtures depending on test order.

- [ ] **Step 3: Rewrite `src/shared/prompts.ts`**

```ts
import type { Profile, JobPosting, FormSchema, ApplicationData } from './types';

export function tailorResumePrompt(profile: Profile, jd: JobPosting, websiteText: string = ''): string {
  return `You are helping a job seeker tailor their resume to a specific posting.

# Job posting
Title: ${jd.title}
URL: ${jd.url}

${jd.jdText}

# Candidate's current resume (markdown)
${profile.resumeMarkdown}
${websiteText ? `\n# PERSONAL WEBSITE\n${websiteText}\n` : ''}
# Candidate preferences
- Target roles: ${profile.preferences.targetRoles.join(', ') || '(none)'}
- Must-haves: ${profile.preferences.mustHaves.join(', ') || '(none)'}
- Dealbreakers: ${profile.preferences.dealbreakers.join(', ') || '(none)'}

# Task
Rewrite the resume to emphasize experience and skills relevant to this posting. Preserve all factual claims; do not invent experience. Output valid markdown only — no preamble, no commentary.`;
}

export function coverLetterPrompt(
  profile: Profile,
  tailoredResumeMd: string | null,
  jd: JobPosting,
  websiteText: string = '',
): string {
  const resume = tailoredResumeMd ?? profile.resumeMarkdown;
  return `Write a cover letter for the following job posting, using the resume below as the candidate's background.

# Job posting
Title: ${jd.title}
URL: ${jd.url}

${jd.jdText}

# Candidate resume (markdown)
${resume}
${websiteText ? `\n# PERSONAL WEBSITE\n${websiteText}\n` : ''}
# Candidate contact
Name: ${profile.contact.name}
Email: ${profile.contact.email}

# Task
Write a ~250-word cover letter in markdown. Open with a specific reference to the role and company. Cite one or two concrete pieces of the candidate's experience that match the posting. Close with a clear call to action. No filler, no clichés.`;
}

export type AnswerFormFieldsArgs = {
  profile: Profile;
  appData: ApplicationData;
  jd: JobPosting;
  resumeMarkdown: string;
  tailoredResumeMarkdown: string | null;
  websiteText: string;
  fields: FormSchema;
};

export function answerFormFieldsPrompt(args: AnswerFormFieldsArgs): string {
  const resume = args.tailoredResumeMarkdown ?? args.resumeMarkdown;
  const jdTruncated = args.jd.jdText.slice(0, 4000);
  const links = args.profile.contact.links.map(l => `${l.label}: ${l.url}`).join(', ') || '(none)';

  return `You help a job applicant fill out an application form. You are given the applicant's resume, optional personal-website content, profile, the job description, and a list of form fields the applicant hasn't already answered through their saved profile. For each field, produce a JSON object with answer, confidence, and an optional one-sentence reasoning. Rules:
- Answer in first person, matching the resume's tone.
- For radio/select fields, answer MUST be one of the provided options strings verbatim. If none fit, choose the closest and set confidence to "low".
- For numeric fields (years of experience, etc.), derive from the resume's timeline. If the resume doesn't support a specific number, estimate conservatively and set confidence to "low".
- For long-form textareas ("Why are you interested in this role?", "Tell us about yourself"): write 2-4 sentences. Reference one specific aspect of the job description and one specific point from the resume or personal website. Don't fabricate experience.
- For sensitive questions (salary, citizenship, demographics) where the profile doesn't supply an answer: return an empty string and confidence "low". Do not guess.
- Output ONLY a JSON object keyed by the exact fieldId strings provided. No prose, no markdown fences.

APPLICANT PROFILE
Name: ${args.appData.legalFirstName} ${args.appData.legalLastName}
Location: ${args.appData.city}, ${args.appData.state}, ${args.appData.country}
Work authorization: ${args.appData.workAuthorized ? 'Authorized' : 'Not authorized'}
Requires sponsorship: ${args.appData.requiresSponsorship ? 'Yes' : 'No'}
Links: ${links}

RESUME (markdown)
${resume}
${args.websiteText ? `\nPERSONAL WEBSITE\n${args.websiteText}\n` : ''}
JOB DESCRIPTION
${jdTruncated}

FORM FIELDS TO ANSWER
${JSON.stringify(args.fields, null, 2)}

Return JSON: { "<fieldId>": { "answer": "...", "confidence": "high"|"low", "reasoning": "..." }, ... }`;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/prompts.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/shared/prompts.ts tests/prompts.test.ts
git commit -m "feat(prompts): add answerFormFieldsPrompt + optional websiteText in tailor/cover prompts"
```

---

### Task 8: Implement `llm-answerer`

**Files:**
- Create: `src/background/llm-answerer.ts`
- Create: `tests/llm-answerer.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/llm-answerer.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { answerUnknownFields } from '../src/background/llm-answerer';
import type { Profile, ApplicationData, JobPosting, FormSchema, ValueMap } from '../src/shared/types';

const profile: Profile = {
  resumeMarkdown: '# Resume',
  personalWebsiteUrl: null,
  preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
  contact: { name: 'Sam', email: 'sam@example.com', phone: null, links: [] },
};
const appData: ApplicationData = {
  legalFirstName: 'Samuel', legalLastName: 'Public',
  city: 'SF', state: 'CA', country: 'United States',
  workAuthorized: true, requiresSponsorship: false,
  howDidYouHear: 'Other',
  eeo: { gender: 'Decline to self-identify', race: 'Decline to self-identify', veteran: 'I do not wish to answer', disability: 'I do not wish to answer' },
  customAnswers: {},
};
const jd: JobPosting = { url: 'u', title: 't', jdText: 'jd', scrapedAt: '' };

const FETCH = vi.fn();
beforeEach(() => {
  FETCH.mockReset();
  // @ts-expect-error
  global.fetch = FETCH;
});

function mockLlm(response: unknown) {
  FETCH.mockResolvedValue({
    ok: true,
    json: async () => ({ content: [{ type: 'text', text: JSON.stringify(response) }] }),
  });
}

describe('answerUnknownFields', () => {
  it('filters out canonical-covered fields before calling LLM', async () => {
    const schema: FormSchema = [
      { fieldId: 'first_name', label: 'First Name', type: 'text', required: true },
      { fieldId: 'years_python', label: 'Years of Python', type: 'number', required: true },
    ];
    const canonical: ValueMap = { firstName: 'Samuel' };
    mockLlm({ years_python: { answer: '5', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.years_python).toBeDefined();
    expect(out.first_name).toBeUndefined();
    const requestBody = JSON.parse((FETCH.mock.calls[0] as any)[1].body);
    const prompt: string = requestBody.messages[0].content;
    expect(prompt).toMatch(/years_python/);
    expect(prompt).not.toMatch(/"fieldId":\s*"first_name"/);
  });

  it('synthesizes empty low-confidence answer for missing keys', async () => {
    const schema: FormSchema = [
      { fieldId: 'missing', label: 'Missing', type: 'text', required: true },
    ];
    mockLlm({});
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.missing).toEqual({ answer: '', confidence: 'low' });
  });

  it('drops unknown returned fieldIds', async () => {
    const schema: FormSchema = [
      { fieldId: 'known', label: 'Known', type: 'text', required: true },
    ];
    mockLlm({ known: { answer: 'x', confidence: 'high' }, ghost: { answer: 'y', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.known).toBeDefined();
    expect((out as any).ghost).toBeUndefined();
  });

  it('downgrades to low-confidence on option mismatch for select', async () => {
    const schema: FormSchema = [
      { fieldId: 'how', label: 'How did you hear?', type: 'select', options: ['LinkedIn', 'Friend'], required: true },
    ];
    mockLlm({ how: { answer: 'Twitter', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.how?.confidence).toBe('low');
  });

  it('normalizes option casing on radio/select when match is case-insensitive', async () => {
    const schema: FormSchema = [
      { fieldId: 'how', label: 'How?', type: 'select', options: ['LinkedIn', 'Friend'], required: true },
    ];
    mockLlm({ how: { answer: 'linkedin', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.how?.answer).toBe('LinkedIn');
    expect(out.how?.confidence).toBe('high');
  });

  it('returns empty object when LLM fails entirely', async () => {
    FETCH.mockRejectedValue(new Error('boom'));
    const schema: FormSchema = [
      { fieldId: 'a', label: 'a', type: 'text', required: false },
    ];
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    // Missing-key synthesis still fires.
    expect(out.a).toEqual({ answer: '', confidence: 'low' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/llm-answerer.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement `src/background/llm-answerer.ts`**

```ts
import type {
  FormSchema, FormFieldSchema, LlmAnswers, ValueMap, Profile, ApplicationData, JobPosting,
} from '../shared/types';
import { matchCanonical } from '../shared/field-matchers';
import { answerFormFieldsPrompt } from '../shared/prompts';
import { callClaudeJson } from './anthropic-client';

export type AnswerUnknownFieldsArgs = {
  schema: FormSchema;
  canonical: ValueMap;
  profile: Profile;
  appData: ApplicationData;
  jd: JobPosting;
  resumeMarkdown: string;
  tailoredResumeMarkdown: string | null;
  websiteText: string;
  apiKey: string;
  model: string;
};

const UNFILLABLE_TYPES: FormFieldSchema['type'][] = ['file', 'unknown', 'checkbox'];

export async function answerUnknownFields(args: AnswerUnknownFieldsArgs): Promise<LlmAnswers> {
  const unmapped = args.schema.filter(f => {
    if (UNFILLABLE_TYPES.includes(f.type)) return false;
    const canonical = matchCanonical(f.label) ?? matchCanonical(f.fieldId);
    if (canonical && args.canonical[canonical] !== undefined) return false;
    return true;
  });

  if (unmapped.length === 0) return {};

  const prompt = answerFormFieldsPrompt({
    profile: args.profile,
    appData: args.appData,
    jd: args.jd,
    resumeMarkdown: args.resumeMarkdown,
    tailoredResumeMarkdown: args.tailoredResumeMarkdown,
    websiteText: args.websiteText,
    fields: unmapped,
  });

  let raw: Record<string, { answer?: unknown; confidence?: unknown; reasoning?: unknown }> | null = null;
  try {
    raw = await callClaudeJson<typeof raw extends infer T ? T : never>({
      apiKey: args.apiKey,
      model: args.model,
      prompt,
      maxTokens: 2048,
    });
  } catch {
    raw = null;
  }

  const inputIds = new Set(unmapped.map(f => f.fieldId));
  const out: LlmAnswers = {};
  if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw)) {
      if (!inputIds.has(key)) continue;
      if (!value || typeof value !== 'object') continue;
      const ans = String((value as any).answer ?? '');
      const conf: 'high' | 'low' = (value as any).confidence === 'high' ? 'high' : 'low';
      const reasoning = typeof (value as any).reasoning === 'string' ? (value as any).reasoning : undefined;
      const field = unmapped.find(f => f.fieldId === key)!;
      let finalAnswer = ans;
      let finalConf = conf;
      if ((field.type === 'select' || field.type === 'radio') && field.options && field.options.length > 0) {
        const match = field.options.find(o => o.toLowerCase() === ans.toLowerCase());
        if (match) finalAnswer = match;
        else finalConf = 'low';
      }
      out[key] = reasoning ? { answer: finalAnswer, confidence: finalConf, reasoning } : { answer: finalAnswer, confidence: finalConf };
    }
  }
  // Synthesize empty low-confidence for any field not returned.
  for (const f of unmapped) {
    if (!out[f.fieldId]) out[f.fieldId] = { answer: '', confidence: 'low' };
  }
  return out;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/llm-answerer.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 5: Commit**

```bash
git add src/background/llm-answerer.ts tests/llm-answerer.test.ts
git commit -m "feat(background): add llm-answerer for unmapped-field generation"
```

---

### Task 9: Update `fill-coordinator` with `stageFill` + new `fillActiveTab` signature

**Files:**
- Modify: `src/background/fill-coordinator.ts`

- [ ] **Step 1: Rewrite `src/background/fill-coordinator.ts`**

```ts
import type {
  FillReport, FormSchema, StagedFill, ValueMap, Profile, ApplicationData, JobPosting,
} from '../shared/types';
import { fillGreenhouse } from '../content/greenhouse-filler';
import { extractFormSchema } from '../content/form-extractor';
import { buildValueMap } from '../shared/field-mapping';
import { matchCanonical } from '../shared/field-matchers';
import { answerUnknownFields } from './llm-answerer';
import { fetchWebsiteContent } from './website-fetcher';

export async function probeForGreenhouseForm(tabId: number): Promise<boolean> {
  const probe = () => {
    if (document.querySelector('#application_form')) return true;
    if (document.querySelector('form[action*="apply"]')) return true;
    if (document.querySelector('input[name^="job_application["]')) return true;
    if (document.querySelector('#application-form, .application--form, .application--container')) return true;
    if (document.querySelector('input[id="first_name"], input[autocomplete="given-name"]')) return true;
    for (const form of document.querySelectorAll('form')) {
      const hasFirst = form.querySelector('input[name="first_name"], input[id="first_name"]');
      const hasEmail = form.querySelector('input[type="email"], input[name="email"], input[id="email"]');
      if (hasFirst || hasEmail) return true;
    }
    if (document.querySelector('form') &&
        Array.from(document.querySelectorAll('h1,h2,h3,h4'))
          .some(h => /apply for this job/i.test(h.textContent ?? ''))) {
      return true;
    }
    return false;
  };
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: probe });
    return Boolean(result?.result);
  } catch {
    return false;
  }
}

export type StageFillArgs = {
  tabId: number;
  profile: Profile;
  appData: ApplicationData;
  jd: JobPosting;
  tailoredResumeMarkdown: string | null;
  coverLetterMd: string | null;
  apiKey: string;
  model: string;
  hasWebsitePermission: boolean;
};

const UNFILLABLE_TYPES = new Set(['file', 'unknown', 'checkbox']);

export async function stageFill(args: StageFillArgs): Promise<StagedFill> {
  // 1. Extract form schema.
  const [extractResult] = await chrome.scripting.executeScript({
    target: { tabId: args.tabId },
    func: extractFormSchema,
  });
  const schema: FormSchema = (extractResult?.result as FormSchema) ?? [];

  // 2. Build canonical value map.
  const canonical = buildValueMap({
    profile: args.profile,
    appData: args.appData,
    coverLetterMd: args.coverLetterMd,
  });

  // 3. Fetch website content (best-effort).
  let websiteText = '';
  let websiteFetchStatus: StagedFill['websiteFetchStatus'] = 'skipped';
  if (args.profile.personalWebsiteUrl && args.hasWebsitePermission) {
    websiteText = await fetchWebsiteContent(args.profile.personalWebsiteUrl);
    websiteFetchStatus = websiteText ? 'ok' : 'failed';
  }

  // 4. LLM-answer the remaining fields.
  let llmAnswers: Record<string, { answer: string; confidence: 'high' | 'low'; reasoning?: string }> = {};
  let llmStatus: StagedFill['llmStatus'] = 'ok';
  try {
    llmAnswers = await answerUnknownFields({
      schema, canonical,
      profile: args.profile,
      appData: args.appData,
      jd: args.jd,
      resumeMarkdown: args.profile.resumeMarkdown,
      tailoredResumeMarkdown: args.tailoredResumeMarkdown,
      websiteText,
      apiKey: args.apiKey,
      model: args.model,
    });
  } catch {
    llmStatus = 'failed';
    llmAnswers = {};
  }

  // 5. Build llmRows + unfillable.
  const canonicalCoveredIds = new Set<string>();
  for (const f of schema) {
    const c = matchCanonical(f.label) ?? matchCanonical(f.fieldId);
    if (c && canonical[c] !== undefined) canonicalCoveredIds.add(f.fieldId);
  }

  const llmRows: StagedFill['llmRows'] = [];
  const unfillable: StagedFill['unfillable'] = [];
  for (const f of schema) {
    if (canonicalCoveredIds.has(f.fieldId)) continue;
    if (UNFILLABLE_TYPES.has(f.type)) {
      const reason: StagedFill['unfillable'][number]['reason'] =
        f.type === 'file' ? 'requires_upload'
          : f.type === 'checkbox' ? 'unknown_type'
            : 'unknown_type';
      unfillable.push({ fieldId: f.fieldId, label: f.label, reason });
      continue;
    }
    const ans = llmAnswers[f.fieldId] ?? { answer: '', confidence: 'low' as const };
    llmRows.push({
      fieldId: f.fieldId,
      label: f.label,
      answer: ans.answer,
      confidence: ans.confidence,
      type: f.type,
      options: f.options,
    });
  }

  return { canonical, llmRows, unfillable, websiteFetchStatus, llmStatus };
}

export type FillActiveTabArgs = {
  tabId: number;
  canonical: ValueMap;
  byFieldId: Record<string, string>;
  acknowledgedSkips: string[];
};

export async function fillActiveTab(args: FillActiveTabArgs): Promise<FillReport | null> {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: args.tabId },
    func: fillGreenhouse,
    args: [{ canonical: args.canonical, byFieldId: args.byFieldId, acknowledgedSkips: args.acknowledgedSkips }],
  });
  return (result?.result as FillReport) ?? null;
}
```

- [ ] **Step 2: Run typecheck**

Run: `npm run typecheck`
Expected: `background/index.ts` still errors (next task fixes it); the coordinator module itself passes.

- [ ] **Step 3: Commit**

```bash
git add src/background/fill-coordinator.ts
git commit -m "feat(background): add stageFill orchestrator and update fillActiveTab signature"
```

---

### Task 10: Update background message router (`src/background/index.ts`)

**Files:**
- Read first: `src/background/index.ts`
- Modify: `src/background/index.ts`

- [ ] **Step 1: Read the file to understand the existing router shape**

Run: `cat src/background/index.ts`
Identify existing message handlers (`preFillCheck`, `fill`, etc.).

- [ ] **Step 2: Replace the `fill` handler and add `stageFill`**

In `src/background/index.ts`, locate the `chrome.runtime.onMessage.addListener` block. Find the existing `case 'fill':` (or equivalent dispatch arm) and replace it with:

```ts
case 'stageFill': {
  (async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) { sendResponse({ error: 'no_active_tab' }); return; }
      const profile = await getProfile();
      const appData = await getApplicationData();
      const apiKey = await getApiKey();
      if (!profile || !appData || !apiKey) {
        sendResponse({ error: 'missing_prerequisites' });
        return;
      }
      const jd = await getCachedJobPosting();
      if (!jd) { sendResponse({ error: 'no_jd_cached' }); return; }
      const tailored = await getLatestArtifact('tailored-resume', jd.url);
      const cover = await getLatestArtifact('cover-letter', jd.url);
      let hasWebsitePermission = false;
      if (profile.personalWebsiteUrl) {
        try {
          hasWebsitePermission = await chrome.permissions.contains({
            origins: [originGlob(profile.personalWebsiteUrl)],
          });
        } catch { hasWebsitePermission = false; }
      }
      const staged = await stageFill({
        tabId: tab.id, profile, appData, jd,
        tailoredResumeMarkdown: tailored?.markdown ?? null,
        coverLetterMd: cover?.markdown ?? null,
        apiKey,
        model: 'claude-sonnet-4-6',
        hasWebsitePermission,
      });
      sendResponse({ staged });
    } catch (e) {
      sendResponse({ error: String(e) });
    }
  })();
  return true;
}

case 'fill': {
  (async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) { sendResponse({ error: 'no_active_tab' }); return; }
      const report = await fillActiveTab({
        tabId: tab.id,
        canonical: msg.canonical,
        byFieldId: msg.byFieldId,
        acknowledgedSkips: msg.acknowledgedSkips,
      });
      sendResponse({ report });
    } catch (e) {
      sendResponse({ error: String(e) });
    }
  })();
  return true;
}
```

Add imports at the top of the file if not already present:

```ts
import { stageFill, fillActiveTab, probeForGreenhouseForm } from './fill-coordinator';
```

Add a helper at the bottom of the file:

```ts
function originGlob(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return '';
  }
}
```

(`getProfile`, `getApplicationData`, `getApiKey`, `getCachedJobPosting`, `getLatestArtifact` are existing exports from `storage.ts`. If `getLatestArtifact(kind, jobUrl)` is not yet a function in storage, see Task 11 — but the existing router uses something equivalent already to feed the current `fill` flow. Use whatever the file already imports.)

- [ ] **Step 3: Run typecheck**

Run: `npm run typecheck`
Expected: PASS, except possibly the panel — fixed in Task 12+.

- [ ] **Step 4: Run all tests**

Run: `npm run test`
Expected: PASS (the router has no direct test, but downstream tests should all still pass).

- [ ] **Step 5: Commit**

```bash
git add src/background/index.ts
git commit -m "feat(background): route stageFill and updated fill messages"
```

---

### Task 11: Update `storage.ts` to support `personalWebsiteUrl`

**Files:**
- Read first: `src/background/storage.ts`
- Modify: `src/background/storage.ts`
- Modify: `tests/storage.test.ts`

- [ ] **Step 1: Read the existing storage module**

Run: `cat src/background/storage.ts`
Identify `getProfile` / `setProfile` and how they map onto `chrome.storage.local`.

- [ ] **Step 2: Write a failing test**

Append to `tests/storage.test.ts`:

```ts
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getProfile, setProfile } from '../src/background/storage';

describe('Profile.personalWebsiteUrl', () => {
  beforeEach(() => {
    const store: Record<string, unknown> = {};
    // @ts-expect-error
    global.chrome = {
      storage: {
        local: {
          get: vi.fn(async (k: string) => ({ [k]: store[k] })),
          set: vi.fn(async (obj: Record<string, unknown>) => { Object.assign(store, obj); }),
        },
      },
    };
  });

  it('round-trips personalWebsiteUrl', async () => {
    await setProfile({
      resumeMarkdown: '# r',
      personalWebsiteUrl: 'https://example.com',
      preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
      contact: { name: 'x', email: 'x@y.z', phone: null, links: [] },
    });
    const p = await getProfile();
    expect(p?.personalWebsiteUrl).toBe('https://example.com');
  });

  it('reads existing profile without the field as null', async () => {
    // @ts-expect-error
    global.chrome.storage.local.get = vi.fn(async () => ({
      profile: {
        resumeMarkdown: '# r',
        preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
        contact: { name: 'x', email: 'x@y.z', phone: null, links: [] },
      },
    }));
    const p = await getProfile();
    expect(p?.personalWebsiteUrl).toBeNull();
  });
});
```

- [ ] **Step 3: Run test — expect failure**

Run: `npx vitest run tests/storage.test.ts`
Expected: FAIL — `getProfile` doesn't normalize the missing field.

- [ ] **Step 4: Update `getProfile` in `src/background/storage.ts`**

Find the existing `getProfile` function and modify the return path to ensure `personalWebsiteUrl` defaults to `null`:

```ts
export async function getProfile(): Promise<Profile | null> {
  const { profile } = await chrome.storage.local.get('profile');
  if (!profile) return null;
  return {
    ...profile,
    personalWebsiteUrl: profile.personalWebsiteUrl ?? null,
  } as Profile;
}
```

`setProfile` requires no change — it writes whatever it's given.

- [ ] **Step 5: Run test — expect pass**

Run: `npx vitest run tests/storage.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add src/background/storage.ts tests/storage.test.ts
git commit -m "feat(storage): default Profile.personalWebsiteUrl to null on read"
```

---

### Task 12: Update onboarding view with website URL field

**Files:**
- Read first: `src/panel/views/onboarding.ts`
- Modify: `src/panel/views/onboarding.ts`

- [ ] **Step 1: Read the existing onboarding view**

Run: `cat src/panel/views/onboarding.ts`
Identify step 2 (preferences / contact). Note how fields are rendered and saved.

- [ ] **Step 2: Add the website URL input**

In `src/panel/views/onboarding.ts`, find step 2's render function. After the LinkedIn URL input, append:

```ts
const websiteRow = document.createElement('div');
websiteRow.className = 'field-row';
websiteRow.innerHTML = `
  <label for="personal-website">Personal website (optional)</label>
  <input type="url" id="personal-website" placeholder="https://yourname.example.com" />
  <small>Public URL Claude can read for additional context about your projects and writing.</small>
`;
form.appendChild(websiteRow);
```

(Adjust the `form` variable name to match the existing code in the file.)

- [ ] **Step 3: Wire save with permission request**

Locate the step 2 save handler. Replace the existing `setProfilePart`-style call with a version that includes the website URL and requests permission:

```ts
const urlInput = document.getElementById('personal-website') as HTMLInputElement;
const url = urlInput.value.trim() || null;
if (url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad scheme');
    const origin = `${u.protocol}//${u.host}/*`;
    await chrome.permissions.request({ origins: [origin] });
  } catch {
    // Invalid URL: surface inline error and abort save.
    urlInput.setCustomValidity('Enter a valid URL starting with http:// or https://');
    urlInput.reportValidity();
    return;
  }
}
// Existing save call — extend payload:
await chrome.runtime.sendMessage({ type: 'setProfilePart', part: 'contact', value: { /* existing contact fields */ } });
await chrome.runtime.sendMessage({ type: 'setProfilePart', part: 'personalWebsiteUrl', value: url });
```

(If the existing `setProfilePart` router handler doesn't accept `'personalWebsiteUrl'` as a part, extend it. Search the SW router for `setProfilePart` and add an arm that calls `setProfile({ ...profile, personalWebsiteUrl: value })`.)

- [ ] **Step 4: Build and load in test Chrome**

Run: `npm run build`
Reload the extension in `chrome://extensions` (test profile).
Walk onboarding. Enter a valid URL on step 2. Confirm Chrome shows the permission prompt for that origin. Accept it.

- [ ] **Step 5: Commit**

```bash
git add src/panel/views/onboarding.ts src/background/index.ts
git commit -m "feat(onboarding): add personal-website URL field with permission request"
```

---

### Task 13: Update settings view with website URL field + re-request button

**Files:**
- Read first: `src/panel/views/settings.ts`
- Modify: `src/panel/views/settings.ts`

- [ ] **Step 1: Read the existing settings view**

Run: `cat src/panel/views/settings.ts`
Identify the profile-editing section.

- [ ] **Step 2: Add the website URL input + permission status**

In the profile-editing section, add:

```ts
const websiteRow = document.createElement('div');
websiteRow.className = 'field-row';
websiteRow.innerHTML = `
  <label for="settings-personal-website">Personal website (optional)</label>
  <input type="url" id="settings-personal-website" value="${profile.personalWebsiteUrl ?? ''}" placeholder="https://yourname.example.com" />
  <button type="button" id="settings-rerequest-permission" style="display:none">Re-request permission</button>
  <span id="settings-permission-status"></span>
`;
container.appendChild(websiteRow);

// Show status:
if (profile.personalWebsiteUrl) {
  const u = new URL(profile.personalWebsiteUrl);
  const origin = `${u.protocol}//${u.host}/*`;
  const granted = await chrome.permissions.contains({ origins: [origin] });
  const status = document.getElementById('settings-permission-status')!;
  const rerequest = document.getElementById('settings-rerequest-permission') as HTMLButtonElement;
  if (granted) {
    status.textContent = '(content accessible)';
  } else {
    status.textContent = '(content not accessible without permission)';
    rerequest.style.display = '';
    rerequest.onclick = async () => {
      await chrome.permissions.request({ origins: [origin] });
      location.reload();
    };
  }
}
```

- [ ] **Step 3: Save handler**

In the settings save handler, extend it to capture the website URL and request permission if changed:

```ts
const urlVal = (document.getElementById('settings-personal-website') as HTMLInputElement).value.trim() || null;
if (urlVal && urlVal !== profile.personalWebsiteUrl) {
  try {
    const u = new URL(urlVal);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad scheme');
    await chrome.permissions.request({ origins: [`${u.protocol}//${u.host}/*`] });
  } catch {
    alert('Invalid URL. Use http:// or https://.');
    return;
  }
}
await chrome.runtime.sendMessage({ type: 'setProfilePart', part: 'personalWebsiteUrl', value: urlVal });
```

- [ ] **Step 4: Build and verify**

Run: `npm run build`
Reload extension. Open Settings. Confirm the field renders with the saved URL (if any) and the permission-status indicator.

- [ ] **Step 5: Commit**

```bash
git add src/panel/views/settings.ts
git commit -m "feat(settings): add personal-website URL field with permission status + re-request"
```

---

### Task 14: Update main view with review-screen sub-state

**Files:**
- Read first: `src/panel/views/main.ts`
- Modify: `src/panel/views/main.ts`
- Modify: `src/panel/styles.css`

- [ ] **Step 1: Read the existing main view**

Run: `cat src/panel/views/main.ts`
Identify the current Fill button handler and where the FillReport is rendered.

- [ ] **Step 2: Add reviewing state**

Near the top of the file (or wherever view-state is held), add:

```ts
type FillStage =
  | { kind: 'idle' }
  | { kind: 'staging' }
  | { kind: 'reviewing'; staged: StagedFill; acknowledged: Set<string>; edits: Map<string, string> }
  | { kind: 'filling' }
  | { kind: 'done'; report: FillReport };
let fillStage: FillStage = { kind: 'idle' };
```

Import `StagedFill` and `FillReport` from `../../shared/types`.

- [ ] **Step 3: Wire the Fill button to call `stageFill`**

Replace the existing Fill button click handler:

```ts
fillBtn.addEventListener('click', async () => {
  fillStage = { kind: 'staging' };
  render();
  const res = await chrome.runtime.sendMessage({ type: 'stageFill' });
  if (res.error) {
    showBanner(`Error: ${res.error}`);
    fillStage = { kind: 'idle' };
    render();
    return;
  }
  const staged: StagedFill = res.staged;
  fillStage = { kind: 'reviewing', staged, acknowledged: new Set(), edits: new Map() };
  render();
});
```

- [ ] **Step 4: Render the review screen**

Add a render branch for `reviewing`:

```ts
function renderReview(state: Extract<FillStage, { kind: 'reviewing' }>): HTMLElement {
  const root = document.createElement('div');
  root.className = 'review-screen';

  if (state.staged.llmStatus === 'failed') {
    const banner = document.createElement('div');
    banner.className = 'banner banner-warning';
    banner.textContent = "Couldn't generate tailored answers — only standard fields will be filled. Edit other fields manually before submitting.";
    root.appendChild(banner);
  }

  // Block 1: canonical
  const block1 = document.createElement('section');
  block1.innerHTML = `<h3>Standard info</h3>`;
  for (const [key, value] of Object.entries(state.staged.canonical)) {
    const row = document.createElement('div');
    row.className = 'review-row';
    row.innerHTML = `<label>${key}</label><input value="${escapeHtml(String(value))}" data-canonical-key="${key}" />`;
    block1.appendChild(row);
  }
  root.appendChild(block1);

  // Block 2: LLM rows
  const block2 = document.createElement('section');
  block2.innerHTML = `<h3>Tailored answers</h3>`;
  for (const row of state.staged.llmRows) {
    const wrap = document.createElement('div');
    wrap.className = `review-row review-row-llm ${row.confidence === 'low' ? 'review-row-low-conf' : ''}`;
    const labelHtml = `<label>${escapeHtml(row.label || row.fieldId)}${row.confidence === 'low' ? ' <span class="pill">review</span>' : ''}</label>`;
    let inputHtml: string;
    if (row.type === 'select' || row.type === 'radio') {
      const opts = (row.options ?? []).map(o =>
        `<option value="${escapeHtml(o)}" ${o === row.answer ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('');
      inputHtml = `<select data-llm-id="${row.fieldId}">${opts}</select>`;
    } else if (row.type === 'textarea') {
      inputHtml = `<textarea rows="4" data-llm-id="${row.fieldId}">${escapeHtml(row.answer)}</textarea>`;
    } else {
      inputHtml = `<input data-llm-id="${row.fieldId}" value="${escapeHtml(row.answer)}" />`;
    }
    wrap.innerHTML = labelHtml + inputHtml;
    block2.appendChild(wrap);
  }
  root.appendChild(block2);

  // Block 3: unfillable + acknowledge
  const block3 = document.createElement('section');
  block3.innerHTML = `<h3>Will not auto-fill</h3>`;
  for (const u of state.staged.unfillable) {
    const wrap = document.createElement('div');
    wrap.className = 'review-row review-row-skip';
    wrap.innerHTML = `
      <label><input type="checkbox" data-skip-id="${u.fieldId}" /> ${escapeHtml(u.label || u.fieldId)} — ${u.reason}</label>
    `;
    block3.appendChild(wrap);
  }
  root.appendChild(block3);

  const confirmBtn = document.createElement('button');
  confirmBtn.id = 'confirm-fill-btn';
  confirmBtn.textContent = 'Confirm and fill';
  confirmBtn.disabled = state.staged.unfillable.length > 0;
  root.appendChild(confirmBtn);

  // Live update: enable confirm only when all acknowledge boxes ticked.
  root.addEventListener('change', () => {
    const skipBoxes = root.querySelectorAll<HTMLInputElement>('input[data-skip-id]');
    const allChecked = Array.from(skipBoxes).every(b => b.checked);
    (root.querySelector('#confirm-fill-btn') as HTMLButtonElement).disabled = !allChecked;
  });

  confirmBtn.addEventListener('click', async () => {
    // Collect edited canonical + llm values + acknowledged skips.
    const canonicalOut: Record<string, string> = { ...state.staged.canonical } as Record<string, string>;
    root.querySelectorAll<HTMLInputElement>('input[data-canonical-key]').forEach(inp => {
      canonicalOut[inp.dataset.canonicalKey!] = inp.value;
    });
    const byFieldId: Record<string, string> = {};
    root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-llm-id]').forEach(inp => {
      byFieldId[(inp as HTMLElement).dataset.llmId!] = inp.value;
    });
    const acknowledgedSkips: string[] = [];
    root.querySelectorAll<HTMLInputElement>('input[data-skip-id]').forEach(inp => {
      if (inp.checked) acknowledgedSkips.push(inp.dataset.skipId!);
    });
    fillStage = { kind: 'filling' };
    render();
    const res = await chrome.runtime.sendMessage({
      type: 'fill', canonical: canonicalOut, byFieldId, acknowledgedSkips,
    });
    if (res.error) {
      showBanner(`Fill error: ${res.error}`);
      fillStage = { kind: 'idle' };
    } else {
      fillStage = { kind: 'done', report: res.report };
    }
    render();
  });

  return root;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
```

- [ ] **Step 5: Add CSS for review blocks**

Append to `src/panel/styles.css`:

```css
.review-screen section { margin: 1rem 0; }
.review-screen h3 { margin: 0 0 0.5rem; font-size: 0.95rem; }
.review-row { display: flex; flex-direction: column; gap: 0.25rem; margin: 0.4rem 0; }
.review-row label { font-size: 0.85rem; color: #444; }
.review-row input, .review-row textarea, .review-row select {
  width: 100%; padding: 0.4rem; box-sizing: border-box;
}
.review-row-llm { border-left: 3px solid transparent; padding-left: 0.5rem; }
.review-row-low-conf { border-left-color: #f0ad4e; }
.pill { background: #f0ad4e; color: white; padding: 0 0.4rem; border-radius: 8px; font-size: 0.7rem; }
.review-row-skip { background: #fff4e5; padding: 0.4rem; border-radius: 4px; }
.banner-warning { background: #fff4e5; padding: 0.5rem; border-radius: 4px; margin: 0.5rem 0; }
#confirm-fill-btn { margin-top: 1rem; }
```

- [ ] **Step 6: Render the post-fill report (Block 4)**

When `fillStage.kind === 'done'`, render the `FillReport`:

```ts
function renderDone(state: Extract<FillStage, { kind: 'done' }>): HTMLElement {
  const r = state.report;
  const root = document.createElement('div');
  root.innerHTML = `
    <h3>Fill complete</h3>
    <p><strong>Filled (${r.filled.length}):</strong></p>
    <ul>${r.filled.map(f => `<li>${escapeHtml(f.label || f.fieldId)} (${f.source})</li>`).join('')}</ul>
    ${r.failed.length ? `<p><strong>Failed:</strong></p><ul>${r.failed.map(f => `<li>${escapeHtml(f.label)}: ${f.reason}</li>`).join('')}</ul>` : ''}
    ${r.acknowledgedSkipped.length ? `<p><strong>Skipped (you'll handle these manually):</strong></p><ul>${r.acknowledgedSkipped.map(s => `<li>${escapeHtml(s.label)}: ${s.reason}</li>`).join('')}</ul>` : ''}
  `;
  return root;
}
```

Hook both `renderReview` and `renderDone` into the existing top-level render switch.

- [ ] **Step 7: Build and run typecheck**

Run: `npm run build && npm run typecheck`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add src/panel/views/main.ts src/panel/styles.css
git commit -m "feat(panel): add review-screen state with three blocks, edits, acknowledge gate"
```

---

### Task 15: Update manifest with `optional_host_permissions`

**Files:**
- Modify: `manifest.json`

- [ ] **Step 1: Add the field**

In `manifest.json`, alongside `host_permissions`, add:

```json
"optional_host_permissions": ["<all_urls>"],
```

The full keys should now be: `permissions`, `host_permissions`, `optional_host_permissions`, `background`, `side_panel`, `action`, `icons`, `minimum_chrome_version`.

- [ ] **Step 2: Build and reload**

Run: `npm run build`
In test Chrome, reload the extension. Go to Settings → personal website. Enter a URL. Confirm Chrome shows the permission prompt.

- [ ] **Step 3: Commit**

```bash
git add manifest.json
git commit -m "feat(manifest): add optional_host_permissions for personal-website fetch"
```

---

### Task 16: Update `field-mapping.test.ts` for regression

**Files:**
- Modify: `tests/field-mapping.test.ts`

- [ ] **Step 1: Ensure profile fixture has `personalWebsiteUrl`**

In the test file, find the `const profile: Profile = { … }` fixture and add `personalWebsiteUrl: null` after `resumeMarkdown`. This is a type fix only; the buildValueMap output should not change.

- [ ] **Step 2: Add a regression assertion**

Append a test:

```ts
it('produces the same canonical keys when personalWebsiteUrl is set', () => {
  const withSite = { ...profile, personalWebsiteUrl: 'https://example.com' };
  const baseline = buildValueMap({ profile, appData, coverLetterMd: null });
  const withSiteMap = buildValueMap({ profile: withSite, appData, coverLetterMd: null });
  expect(Object.keys(withSiteMap).sort()).toEqual(Object.keys(baseline).sort());
});
```

- [ ] **Step 3: Run all tests**

Run: `npm run test`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add tests/field-mapping.test.ts
git commit -m "test(field-mapping): regression guard for personalWebsiteUrl no-op on value map"
```

---

### Task 17: Update `MANUAL_TEST_PLAN.md`

**Files:**
- Modify: `MANUAL_TEST_PLAN.md`

- [ ] **Step 1: Append Test 9**

Append to `MANUAL_TEST_PLAN.md`:

```markdown
## Test 9 — LLM-driven form fill (v1.1)

### 9.1 Personal-website context
- [ ] Settings → set Personal website to `https://akanshajain231999.github.io/`. Grant permission.
- [ ] Open a Greenhouse application form with a "What projects have you worked on?" textarea.
- [ ] Click **Fill application**. Verify the review screen shows an LLM answer that references content visible on the website (e.g., a project the resume doesn't mention).

### 9.2 LLM offline
- [ ] On a Greenhouse application form, disable Wi-Fi.
- [ ] Click **Fill application**. After ~5 seconds the review screen renders with a banner: "Couldn't generate tailored answers — only standard fields will be filled."
- [ ] Confirm. Canonical fields fill correctly; tailored block is empty.

### 9.3 Long-form textarea
- [ ] Open a Greenhouse form with a multi-paragraph "Why this role?" textarea.
- [ ] Click Fill. Verify the LLM produces a 2–4 sentence answer referencing a JD specific.

### 9.4 Option-constrained select
- [ ] Open a Greenhouse form with a "How did you hear about us?" select.
- [ ] Click Fill. Verify the LLM answer maps to one of the actual option strings.

### 9.5 Acknowledge-skip gate
- [ ] On a Greenhouse form with a resume upload field, click Fill.
- [ ] Confirm-and-fill is disabled.
- [ ] Tick the resume acknowledge checkbox. Confirm-and-fill enables.

### 9.6 Inline edit
- [ ] On the review screen, edit an LLM-generated row to a custom value.
- [ ] Click Confirm. Verify the form on the page receives the edited value, not the LLM's original.
```

- [ ] **Step 2: Commit**

```bash
git add MANUAL_TEST_PLAN.md
git commit -m "docs: add Test 9 manual integration tests for LLM-driven fill"
```

---

### Task 18: Full build + test sweep

- [ ] **Step 1: Run typecheck**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 2: Run all tests**

Run: `npm run test`
Expected: PASS, all suites green.

- [ ] **Step 3: Run build**

Run: `npm run build`
Expected: PASS — `dist/` produced.

- [ ] **Step 4: Reload extension in test Chrome and walk Test 9**

In `chrome://extensions` (test profile), reload AutoProjectResume. Walk Test 9.1–9.6 as written. Note any failures.

- [ ] **Step 5: Commit any fixes**

If steps 1–4 surfaced bugs, fix and commit per-bug.

---

## Self-review

**Spec coverage:**
- §3 (LLM regenerated per fill, one batched call, best-effort website, runtime permission): Tasks 5, 6, 8, 12, 13, 15 ✓
- §5 (extract → answer → fill architecture): Tasks 3, 4, 8, 9 ✓
- §6 (component table): every row maps to a task above ✓
- §7 (type changes): Task 1 ✓
- §8 (prompts): Task 7 ✓
- §9 (error handling): Task 8 (LLM failure → empty + low-conf fallback), Task 9 (`llmStatus: 'failed'`), Task 14 (banner + acknowledge gate); inline error on invalid URL: Tasks 12, 13 ✓
- §10 (tests): Tasks 2, 4, 5, 6, 7, 8, 16, 17 ✓
- §11 (file structure): all new files created in Tasks 2, 4, 5, 8 ✓
- §12 (open questions): deferred, no plan tasks needed ✓

**Placeholder scan:** No "TBD"/"TODO"/"appropriate"/"similar to". Each step has concrete code or commands.

**Type consistency:**
- `Profile.personalWebsiteUrl: string | null` — used consistently across Tasks 1, 7, 8, 11, 12, 13.
- `FillReport` fields `filled / failed / acknowledgedSkipped` — used in Tasks 1, 3, 9, 14.
- `StagedFill.llmRows` / `StagedFill.unfillable` / `websiteFetchStatus` / `llmStatus` — defined in Task 1, produced in Task 9, consumed in Task 14.
- `FillGreenhouseArgs.{canonical, byFieldId, acknowledgedSkips}` — same names in Tasks 3, 9, 10, 14.
- `fieldId` is consistently the unit of identity end-to-end.

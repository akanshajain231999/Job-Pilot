# Sub-project 3 — Generic Form Fill + File Attach · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Supersedes** the provisional `docs/2026-05-26-subproject-3-form-fill-attach-plan.md`. Authored from `docs/2026-05-27-subproject-3-form-fill-attach-spec.md`.

**Goal:** A headless engine that, on a job application page, fills the form from the master profile + Claude and attaches the SP2 resume/cover PDFs — and never submits.

**Architecture:** Background-orchestrated, on-demand programmatic injection. The service worker requests per-site permission, injects self-contained content functions (detect → read → fill → attach), and maps fields itself (deterministic from profile/artifact + Claude for the rest). Content code is stateless and serializable across the `executeScript` boundary.

**Tech Stack:** TypeScript, esbuild, `chrome.scripting`/`chrome.permissions`, `DataTransfer`/synthetic events, the SP1 Claude client (`callClaude`/`callClaudeJson`), SP2 `JobArtifact`. Verification uses **vitest + jsdom** (already installed) for pure/DOM-readable modules; `DataTransfer`-dependent code is verified live.

**Build approach:** functionality-first (project convention: tests after functionality, no TDD). Each task: write the module with complete code → add a runnable vitest check where the environment allows → `npx tsc --noEmit` + `node esbuild.config.mjs` green → commit.

---

## Conventions for every task

- Run typecheck + build before each commit:
  - `npx tsc --noEmit` → expect no output
  - `node esbuild.config.mjs` → expect exit 0
- Run tests where the task adds them: `npx vitest run` (config already globs `tests/**/*.test.ts`).
- Content functions in `src/content/*` are passed to `executeScript({ func })`; they **must not import** anything and may reference only DOM globals + their JSON args.
- Logger pattern: `import { createLogger } from '../shared/logger'; const log = createLogger('<scope>');`
- Message/handler pattern matches `src/background/index.ts` (switch in `handle()`), `src/shared/types.ts` (`Message` union), and `src/panel/app.ts` `send<T>()`.

---

## File structure

```
src/shared/
  form-types.ts       types: FieldType, FormFieldSchema, FormSchema, CanonicalField, ValueEntry,
                      ValueMap, FieldResult, AttachResult, FillReport
  field-matchers.ts   pure classification: matchCanonical(field), isSensitive(field)
  answer-prompts.ts   customQuestionsPrompt(profile, jdText, questions) -> prompt string
src/content/          (each a single self-contained, import-free function)
  detect.ts           detectForm(): { isApplicationForm, formCount }
  read-form.ts        readForm(): FormSchema
  fill.ts             fillFields(valueMap): FieldResult[]
  attach.ts           attachFile(arg): AttachResult
src/background/
  form-mapper.ts      mapFields(schema, profile, artifact, apiKey) -> { valueMap, aiMeta }
  fill-coordinator.ts fillApplicationPage(tabId, origin, profile, artifact, apiKey) -> FillReport
src/shared/types.ts   + Message variants: 'detectForm', 'fillPage'
src/background/index.ts + handlers
manifest.json         + optional_host_permissions
tests/
  shared/field-matchers.test.ts
  content/read-form.test.ts
  content/detect.test.ts
  content/fill.test.ts
  background/form-mapper.test.ts
  fixtures/forms/lever-application.html   (captured in Task 9)
```

---

## Task 1: Form schema + value types

**Files:**
- Create: `src/shared/form-types.ts`

- [ ] **Step 1: Write the types**

```ts
// Shared types for SP3 form fill. FormSchema is produced in the page (read-form),
// ValueMap is produced in the background (form-mapper), and both cross the
// executeScript boundary as plain JSON, so every field here is JSON-serializable.

export type FieldType =
  | 'text' | 'email' | 'tel' | 'url' | 'textarea' | 'select'
  | 'radio' | 'checkbox' | 'date' | 'number' | 'file' | 'unknown';

export type FormFieldSchema = {
  selector: string;            // stable selector to re-find the field at fill time
  label: string;               // best human label
  name: string;                // name || id || autocomplete
  type: FieldType;
  options?: { value: string; label: string }[]; // select/radio only
  required: boolean;
};

export type FileInputSchema = { selector: string; label: string; accept: string };

export type FormSchema = {
  url: string;
  fields: FormFieldSchema[];     // excludes file inputs
  fileInputs: FileInputSchema[];
};

export type CanonicalField =
  | 'firstName' | 'lastName' | 'fullName' | 'email' | 'phone'
  | 'city' | 'state' | 'country' | 'location'
  | 'linkedin' | 'github' | 'website' | 'coverLetter';

export type ValueEntry = {
  value: string;
  source: 'profile' | 'ai';
  confidence?: number;                  // ai only, 0..1
  flagged?: 'review' | 'sensitive';     // review = low-confidence ai; sensitive = left blank
};

// keyed by FormFieldSchema.selector
export type ValueMap = Record<string, ValueEntry>;

export type FieldResult = {
  selector: string;
  label: string;
  status: 'filled' | 'skipped' | 'failed';
  reason?: string;
};

export type AttachResult = {
  kind: 'resume' | 'cover';
  status: 'attached' | 'manual';
  method?: 'input' | 'drop';
  reason?: string;
};

export type FillReport = {
  url: string;
  filled: FieldResult[];
  needsReview: FieldResult[];   // ai answers flagged 'review'
  sensitive: FieldResult[];     // EEO/salary left blank
  unfillable: FieldResult[];    // unknown/unsupported
  attachments: AttachResult[];
};
```

- [ ] **Step 2: Typecheck + commit**

```bash
npx tsc --noEmit
git add src/shared/form-types.ts
git commit -m "feat(sp3): form schema + value types"
```

---

## Task 2: Deterministic field matchers

**Files:**
- Create: `src/shared/field-matchers.ts`
- Test: `tests/shared/field-matchers.test.ts`

- [ ] **Step 1: Write the matchers**

```ts
// Pure classification of a form field into a canonical profile field or a
// "sensitive" bucket (EEO/demographic/salary, which we deliberately leave blank).
// No DOM, no values — value resolution lives in form-mapper.

import type { FormFieldSchema, CanonicalField } from './form-types';

const hay = (f: FormFieldSchema) => `${f.label} ${f.name}`.toLowerCase();

// Order matters: more specific patterns first (firstName before generic "name").
const CANONICAL_RULES: { canonical: CanonicalField; test: (s: string) => boolean }[] = [
  { canonical: 'firstName', test: (s) => /first[\s_-]?name|given[\s_-]?name|fname/.test(s) },
  { canonical: 'lastName',  test: (s) => /last[\s_-]?name|surname|family[\s_-]?name|lname/.test(s) },
  { canonical: 'email',     test: (s) => /e-?mail/.test(s) },
  { canonical: 'phone',     test: (s) => /phone|mobile|tel\b/.test(s) },
  { canonical: 'linkedin',  test: (s) => /linkedin/.test(s) },
  { canonical: 'github',    test: (s) => /github/.test(s) },
  { canonical: 'website',   test: (s) => /portfolio|personal site|website|\bweb\b/.test(s) },
  { canonical: 'coverLetter', test: (s) => /cover[\s_-]?letter/.test(s) },
  { canonical: 'city',      test: (s) => /\bcity\b/.test(s) },
  { canonical: 'state',     test: (s) => /\bstate\b|province|region/.test(s) },
  { canonical: 'country',   test: (s) => /\bcountry\b/.test(s) },
  { canonical: 'location',  test: (s) => /location|address|where.*based/.test(s) },
  { canonical: 'fullName',  test: (s) => /\b(full[\s_-]?name|your name|name)\b/.test(s) },
];

const SENSITIVE = /gender|\bsex\b|race|ethnic|hispanic|latino|veteran|disab|sexual orientation|salary|compensation expectation|expected (pay|salary|comp)|desired salary/;

export function matchCanonical(field: FormFieldSchema): CanonicalField | null {
  const s = hay(field);
  for (const r of CANONICAL_RULES) if (r.test(s)) return r.canonical;
  return null;
}

export function isSensitive(field: FormFieldSchema): boolean {
  return SENSITIVE.test(hay(field));
}
```

- [ ] **Step 2: Write the test**

```ts
// tests/shared/field-matchers.test.ts
import { describe, it, expect } from 'vitest';
import { matchCanonical, isSensitive } from '../../src/shared/field-matchers';
import type { FormFieldSchema } from '../../src/shared/form-types';

const f = (label: string, name: string, type: FormFieldSchema['type'] = 'text'): FormFieldSchema =>
  ({ selector: `#${name}`, label, name, type, required: false });

describe('matchCanonical', () => {
  it('maps Greenhouse-style fields', () => {
    expect(matchCanonical(f('First Name *', 'job_application[first_name]'))).toBe('firstName');
    expect(matchCanonical(f('Last Name *', 'job_application[last_name]'))).toBe('lastName');
    expect(matchCanonical(f('Email *', 'job_application[email]', 'email'))).toBe('email');
    expect(matchCanonical(f('Phone', 'job_application[phone]', 'tel'))).toBe('phone');
    expect(matchCanonical(f('LinkedIn URL', 'job_application[urls_attributes][0][value]'))).toBe('linkedin');
    expect(matchCanonical(f('Cover letter', 'job_application[cover_letter_text]', 'textarea'))).toBe('coverLetter');
  });
  it('returns null for custom questions', () => {
    expect(matchCanonical(f('Why do you want to work here? *', 'custom_42', 'textarea'))).toBeNull();
    expect(matchCanonical(f('How many years of Python experience?', 'years_python'))).toBeNull();
  });
});

describe('isSensitive', () => {
  it('flags EEO + salary, not normal fields', () => {
    expect(isSensitive(f('Gender', 'candidate_demographic[gender]', 'select'))).toBe(true);
    expect(isSensitive(f('Desired salary', 'salary'))).toBe(true);
    expect(isSensitive(f('Email', 'email'))).toBe(false);
    expect(isSensitive(f('Are you authorized to work in the US?', 'auth_radio', 'radio'))).toBe(false);
  });
});
```

- [ ] **Step 3: Run tests, typecheck, commit**

```bash
npx vitest run tests/shared/field-matchers.test.ts   # expect: pass
npx tsc --noEmit
git add src/shared/field-matchers.ts tests/shared/field-matchers.test.ts
git commit -m "feat(sp3): deterministic field matchers + tests"
```

---

## Task 3: Form reader (content)

**Files:**
- Create: `src/content/read-form.ts`
- Test: `tests/content/read-form.test.ts`

- [ ] **Step 1: Write the self-contained reader**

```ts
// Self-contained: injected via executeScript({ func: readForm }). No imports.
// Walks the application form's controls into a FormSchema. Radio/checkbox groups
// collapse to one entry per name. File inputs are split out for the attach step.
// The return type mirrors src/shared/form-types.ts (kept in sync by hand).

export function readForm(): {
  url: string;
  fields: { selector: string; label: string; name: string; type: string; options?: { value: string; label: string }[]; required: boolean }[];
  fileInputs: { selector: string; label: string; accept: string }[];
} {
  const sel = (el: Element): string => {
    if (el.id) return `#${CSS.escape(el.id)}`;
    const name = el.getAttribute('name');
    if (name) {
      const same = Array.from(document.querySelectorAll(`[name="${CSS.escape(name)}"]`));
      if (same.length === 1) return `[name="${CSS.escape(name)}"]`;
      const idx = same.indexOf(el);
      return `[name="${CSS.escape(name)}"]:nth-of-type(${idx + 1})`;
    }
    const tag = el.tagName.toLowerCase();
    const peers = Array.from(document.querySelectorAll(tag));
    return `${tag}:nth-of-type(${peers.indexOf(el) + 1})`;
  };

  const labelFor = (el: Element): string => {
    const id = el.id;
    if (id) {
      const lab = document.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (lab?.textContent) return lab.textContent.trim().replace(/\s*\*\s*$/, '');
    }
    const aria = el.getAttribute('aria-label');
    if (aria) return aria.trim();
    const wrapLab = el.closest('label');
    if (wrapLab?.textContent) return wrapLab.textContent.trim();
    const fs = el.closest('fieldset');
    const legend = fs?.querySelector('legend');
    if (legend?.textContent) return legend.textContent.trim();
    const ph = el.getAttribute('placeholder');
    return ph ? ph.trim() : (el.getAttribute('name') || '');
  };

  const typeOf = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea') return 'textarea';
    if (tag === 'select') return 'select';
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    const known = ['text', 'email', 'tel', 'url', 'radio', 'checkbox', 'date', 'number', 'file'];
    return known.includes(t) ? t : 'unknown';
  };

  const form = document.querySelector('form#application_form, form[action*="apply"], form') as HTMLFormElement | null;
  const root: ParentNode = form ?? document;
  const controls = Array.from(root.querySelectorAll('input, select, textarea')) as HTMLElement[];

  const fields: ReturnType<typeof readForm>['fields'] = [];
  const fileInputs: ReturnType<typeof readForm>['fileInputs'] = [];
  const seenRadioName = new Set<string>();

  for (const el of controls) {
    const type = typeOf(el);
    if (type === 'file') {
      fileInputs.push({ selector: sel(el), label: labelFor(el), accept: el.getAttribute('accept') || '' });
      continue;
    }
    const name = el.getAttribute('name') || el.id || '';
    if ((type === 'radio' || type === 'checkbox') && name) {
      if (seenRadioName.has(name)) continue;
      seenRadioName.add(name);
      const group = Array.from(root.querySelectorAll(`[name="${CSS.escape(name)}"]`)) as HTMLInputElement[];
      const options = group.map((g) => ({ value: g.value, label: (g.closest('label')?.textContent || g.value).trim() }));
      fields.push({ selector: `[name="${CSS.escape(name)}"]`, label: labelFor(el), name, type, options, required: group.some((g) => g.required) });
      continue;
    }
    const f: typeof fields[number] = {
      selector: sel(el), label: labelFor(el), name: name || el.id, type,
      required: (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true',
    };
    if (type === 'select') {
      f.options = Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, label: o.text.trim() }));
    }
    fields.push(f);
  }

  return { url: location.href, fields, fileInputs };
}
```

- [ ] **Step 2: Write the test (jsdom)**

```ts
// tests/content/read-form.test.ts
// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readForm } from '../../src/content/read-form';

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(
    join(process.cwd(), 'tests/fixtures/forms/greenhouse-application.html'), 'utf8',
  );
});

describe('readForm (Greenhouse fixture)', () => {
  it('extracts non-file fields with labels + types', () => {
    const { fields } = readForm();
    const by = (name: string) => fields.find((f) => f.name.includes(name) || f.selector.includes(name));
    expect(by('first_name')?.label).toBe('First Name');
    expect(by('email')?.type).toBe('email');
    expect(by('phone')?.type).toBe('tel');
    expect(by('custom_42')?.label).toBe('Why do you want to work here?');
    expect(by('custom_42')?.required).toBe(true);
  });
  it('captures select options and radio groups', () => {
    const { fields } = readForm();
    const gender = fields.find((f) => f.selector.includes('gender'));
    expect(gender?.type).toBe('select');
    expect(gender?.options?.map((o) => o.value)).toContain('Female');
    const auth = fields.find((f) => f.name === 'auth_radio');
    expect(auth?.type).toBe('radio');
    expect(auth?.options?.map((o) => o.value).sort()).toEqual(['no', 'yes']);
  });
  it('splits the resume file input out of fields', () => {
    const { fields, fileInputs } = readForm();
    expect(fields.some((f) => f.type === 'file')).toBe(false);
    expect(fileInputs.some((fi) => fi.selector.includes('resume'))).toBe(true);
  });
});
```

- [ ] **Step 3: Run tests, typecheck, commit**

```bash
npx vitest run tests/content/read-form.test.ts   # expect: pass
npx tsc --noEmit
git add src/content/read-form.ts tests/content/read-form.test.ts
git commit -m "feat(sp3): self-contained form reader + jsdom test"
```

---

## Task 4: Form detection (content)

**Files:**
- Create: `src/content/detect.ts`
- Test: `tests/content/detect.test.ts`

- [ ] **Step 1: Write the self-contained detector**

```ts
// Self-contained: injected via executeScript({ func: detectForm }). No imports.
// Heuristic: a page is an application form if it has a <form> containing a file
// input or an email/name field, or an "apply" affordance near a form.

export function detectForm(): { isApplicationForm: boolean; formCount: number } {
  const forms = Array.from(document.querySelectorAll('form'));
  const looksLikeApply = (form: Element): boolean => {
    if (form.querySelector('input[type="file"]')) return true;
    if (form.querySelector('input[type="email"], [name*="email" i], [id*="email" i]')) return true;
    if (form.querySelector('[name*="first_name" i], [id*="first_name" i], [autocomplete="given-name"]')) return true;
    return false;
  };
  const applyForms = forms.filter(looksLikeApply);
  const headingHints = /apply|application|submit your/i.test(document.body?.innerText?.slice(0, 2000) || '');
  return {
    isApplicationForm: applyForms.length > 0 || (forms.length > 0 && headingHints),
    formCount: applyForms.length || forms.length,
  };
}
```

- [ ] **Step 2: Write the test (jsdom)**

```ts
// tests/content/detect.test.ts
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectForm } from '../../src/content/detect';

describe('detectForm', () => {
  it('detects the Greenhouse application form', () => {
    document.documentElement.innerHTML = readFileSync(
      join(process.cwd(), 'tests/fixtures/forms/greenhouse-application.html'), 'utf8');
    const r = detectForm();
    expect(r.isApplicationForm).toBe(true);
    expect(r.formCount).toBeGreaterThanOrEqual(1);
  });
  it('returns false on a plain page', () => {
    document.documentElement.innerHTML = '<body><p>just an article</p></body>';
    expect(detectForm().isApplicationForm).toBe(false);
  });
});
```

- [ ] **Step 3: Run tests, typecheck, commit**

```bash
npx vitest run tests/content/detect.test.ts   # expect: pass
npx tsc --noEmit
git add src/content/detect.ts tests/content/detect.test.ts
git commit -m "feat(sp3): self-contained form detection + test"
```

---

## Task 5: Field mapper + answer prompt (background)

**Files:**
- Create: `src/shared/answer-prompts.ts`
- Create: `src/background/form-mapper.ts`
- Test: `tests/background/form-mapper.test.ts`

- [ ] **Step 1: Write the answer prompt**

```ts
// src/shared/answer-prompts.ts
// Prompt Claude to answer the custom (non-canonical, non-sensitive) application
// questions from the profile + JD. Returns JSON keyed by selector. Select/radio
// answers must be one of the provided option values.

import type { MasterProfile } from './types';
import type { FormFieldSchema } from './form-types';

export function customQuestionsPrompt(profile: MasterProfile, jdText: string, questions: FormFieldSchema[]): string {
  const qs = questions.map((q) => ({
    selector: q.selector,
    question: q.label,
    type: q.type,
    options: q.options?.map((o) => o.value) ?? undefined,
  }));
  return [
    'You are filling a job application for the candidate. Using ONLY the candidate profile and the job description, answer each question truthfully and concisely.',
    'Rules: never invent facts not supported by the profile. For select/radio questions, the answer MUST be exactly one of the given option values. If you cannot answer from the profile, set confidence to 0 and answer "".',
    '',
    'Return ONLY JSON: { "answers": [ { "selector": string, "answer": string, "confidence": number /*0..1*/ } ] }',
    '',
    `CANDIDATE PROFILE:\n${JSON.stringify({ summary: profile.summary, experience: profile.experience, skills: profile.skills, education: profile.education }, null, 2)}`,
    '',
    `JOB DESCRIPTION:\n${jdText.slice(0, 6000)}`,
    '',
    `QUESTIONS:\n${JSON.stringify(qs, null, 2)}`,
  ].join('\n');
}
```

- [ ] **Step 2: Write the mapper**

```ts
// src/background/form-mapper.ts
// Turn a FormSchema into a ValueMap: deterministic profile/artifact values for
// canonical fields, Claude answers (with confidence) for custom questions, and
// blanks flagged 'sensitive' for EEO/salary fields. Pure-ish: Claude is injected
// via the apiKey arg through callClaudeJson.

import { callClaudeJson } from './anthropic-client';
import { customQuestionsPrompt } from '../shared/answer-prompts';
import { matchCanonical, isSensitive } from '../shared/field-matchers';
import { createLogger } from '../shared/logger';
import type { MasterProfile, JobArtifact, CanonicalField } from '../shared/types';
import type { FormSchema, FormFieldSchema, ValueMap } from '../shared/types';

const log = createLogger('mapper');
const CONFIDENCE_FLOOR = 0.7;

function canonicalValue(c: CanonicalField, profile: MasterProfile, artifact: JobArtifact): string {
  const nameParts = profile.contact.name.trim().split(/\s+/);
  switch (c) {
    case 'firstName':   return nameParts[0] ?? '';
    case 'lastName':    return nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';
    case 'fullName':    return profile.contact.name;
    case 'email':       return profile.contact.email;
    case 'phone':       return profile.contact.phone;
    case 'city':        return profile.contact.city;
    case 'state':       return profile.contact.state;
    case 'country':     return profile.contact.country;
    case 'location':    return [profile.contact.city, profile.contact.state].filter(Boolean).join(', ');
    case 'linkedin':    return profile.links.linkedin;
    case 'github':      return profile.links.github;
    case 'website':     return profile.links.website;
    case 'coverLetter': return artifact.letterText;
  }
}

// Constrain a select/radio answer to a real option value (exact, else case-insensitive label match).
function coerceOption(field: FormFieldSchema, answer: string): { value: string; ok: boolean } {
  if (!field.options) return { value: answer, ok: true };
  const exact = field.options.find((o) => o.value === answer);
  if (exact) return { value: exact.value, ok: true };
  const ci = field.options.find((o) => o.value.toLowerCase() === answer.toLowerCase() || o.label.toLowerCase() === answer.toLowerCase());
  return ci ? { value: ci.value, ok: true } : { value: '', ok: false };
}

export async function mapFields(
  schema: FormSchema,
  profile: MasterProfile,
  artifact: JobArtifact,
  apiKey: string,
): Promise<ValueMap> {
  const valueMap: ValueMap = {};
  const custom: FormFieldSchema[] = [];

  for (const field of schema.fields) {
    if (isSensitive(field)) { valueMap[field.selector] = { value: '', source: 'profile', flagged: 'sensitive' }; continue; }
    const c = matchCanonical(field);
    if (c) {
      const value = canonicalValue(c, profile, artifact);
      if (value) valueMap[field.selector] = { value, source: 'profile' };
      else custom.push(field); // canonical but profile has no value -> let AI try
    } else {
      custom.push(field);
    }
  }

  if (custom.length) {
    const out = await callClaudeJson<{ answers: { selector: string; answer: string; confidence: number }[] }>({
      apiKey, prompt: customQuestionsPrompt(profile, artifact.jdText, custom),
    });
    const byId = new Map(custom.map((f) => [f.selector, f]));
    for (const a of out?.answers ?? []) {
      const field = byId.get(a.selector);
      if (!field) continue;
      const { value, ok } = coerceOption(field, a.answer ?? '');
      const confidence = ok ? (a.confidence ?? 0) : 0;
      if (!value) { valueMap[field.selector] = { value: '', source: 'ai', confidence: 0, flagged: 'review' }; continue; }
      valueMap[field.selector] = { value, source: 'ai', confidence, flagged: confidence < CONFIDENCE_FLOOR ? 'review' : undefined };
    }
    // Custom fields with no answer at all -> flagged for review, blank.
    for (const f of custom) if (!valueMap[f.selector]) valueMap[f.selector] = { value: '', source: 'ai', confidence: 0, flagged: 'review' };
  }

  log.debug('mapped', { fields: schema.fields.length, ai: custom.length });
  return valueMap;
}
```

- [ ] **Step 3: Re-export form-types from shared/types for ergonomic imports**

Modify `src/shared/types.ts` — add at the end:

```ts
export type {
  FieldType, FormFieldSchema, FileInputSchema, FormSchema,
  CanonicalField, ValueEntry, ValueMap, FieldResult, AttachResult, FillReport,
} from './form-types';
```

- [ ] **Step 4: Write the mapper test (stubbed Claude)**

```ts
// tests/background/form-mapper.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/background/anthropic-client', () => ({
  callClaudeJson: vi.fn(async () => ({
    answers: [
      { selector: '[name="auth_radio"]', answer: 'yes', confidence: 0.9 },
      { selector: '#years_python', answer: '5', confidence: 0.4 },
      { selector: '#custom_42', answer: 'Because I admire the mission.', confidence: 0.8 },
    ],
  })),
}));

import { mapFields } from '../../src/background/form-mapper';
import type { FormSchema, MasterProfile, JobArtifact } from '../../src/shared/types';

const profile: MasterProfile = {
  contact: { name: 'Akansha Jain', email: 'a@x.com', phone: '+1 555', city: 'San Jose', state: 'CA', country: 'USA' },
  links: { linkedin: 'linkedin.com/in/akansha', github: '', website: '' },
  summary: 's', experience: [], education: [], skills: ['Python'], projects: [], certifications: [],
};
const artifact: JobArtifact = {
  jobUrl: 'u', jobTitle: 't', jdText: 'We need Python.', tailored: { summary: '', experience: [], skills: [] },
  letterText: 'Dear team', resumePdf: '', coverPdf: '', createdAt: '2026-05-27',
};
const schema: FormSchema = {
  url: 'u',
  fileInputs: [],
  fields: [
    { selector: '#first_name', label: 'First Name', name: 'first_name', type: 'text', required: true },
    { selector: '#email', label: 'Email', name: 'email', type: 'email', required: true },
    { selector: '#linkedin', label: 'LinkedIn URL', name: 'linkedin', type: 'text', required: false },
    { selector: '#gender', label: 'Gender', name: 'gender', type: 'select', required: false, options: [{ value: 'Female', label: 'Female' }] },
    { selector: '[name="auth_radio"]', label: 'Authorized to work?', name: 'auth_radio', type: 'radio', required: false, options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
    { selector: '#years_python', label: 'Years of Python', name: 'years_python', type: 'text', required: true },
    { selector: '#custom_42', label: 'Why do you want to work here?', name: 'custom_42', type: 'textarea', required: true },
  ],
};

describe('mapFields', () => {
  let vm: Awaited<ReturnType<typeof mapFields>>;
  beforeEach(async () => { vm = await mapFields(schema, profile, artifact, 'key'); });

  it('fills canonical fields from profile', () => {
    expect(vm['#first_name']).toEqual({ value: 'Akansha', source: 'profile' });
    expect(vm['#email'].value).toBe('a@x.com');
    expect(vm['#linkedin'].value).toBe('linkedin.com/in/akansha');
  });
  it('leaves sensitive fields blank + flagged', () => {
    expect(vm['#gender']).toEqual({ value: '', source: 'profile', flagged: 'sensitive' });
  });
  it('uses AI answers, constrained to options, with confidence flags', () => {
    expect(vm['[name="auth_radio"]']).toMatchObject({ value: 'yes', source: 'ai', confidence: 0.9 });
    expect(vm['[name="auth_radio"]'].flagged).toBeUndefined();
    expect(vm['#years_python']).toMatchObject({ value: '5', source: 'ai', flagged: 'review' }); // 0.4 < 0.7
    expect(vm['#custom_42'].value).toContain('mission');
  });
});
```

- [ ] **Step 5: Run tests, typecheck, build, commit**

```bash
npx vitest run tests/background/form-mapper.test.ts   # expect: pass
npx tsc --noEmit
node esbuild.config.mjs
git add src/shared/answer-prompts.ts src/background/form-mapper.ts src/shared/types.ts tests/background/form-mapper.test.ts
git commit -m "feat(sp3): field mapper (profile + AI answers + sensitive) + tests"
```

---

## Task 6: Filler (content)

**Files:**
- Create: `src/content/fill.ts`
- Test: `tests/content/fill.test.ts`

- [ ] **Step 1: Write the self-contained filler**

```ts
// Self-contained: injected via executeScript({ func: fillFields, args: [valueMap] }).
// No imports. Writes values into fields and dispatches input/change so framework
// listeners (React/Vue) register the change. Blank entries are skipped (sensitive
// or no-answer). Returns a FieldResult[] (shape mirrors src/shared/form-types.ts).

export function fillFields(valueMap: Record<string, { value: string; flagged?: 'review' | 'sensitive' }>):
  { selector: string; label: string; status: 'filled' | 'skipped' | 'failed'; reason?: string }[] {

  const results: ReturnType<typeof fillFields> = [];
  const setNative = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value); else (el as any).value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  for (const [selector, entry] of Object.entries(valueMap)) {
    const label = selector;
    if (entry.flagged === 'sensitive' || entry.value === '') { results.push({ selector, label, status: 'skipped', reason: entry.flagged ?? 'empty' }); continue; }
    try {
      const nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
      if (!nodes.length) { results.push({ selector, label, status: 'failed', reason: 'not found' }); continue; }
      const first = nodes[0] as HTMLInputElement;
      const type = (first.getAttribute('type') || first.tagName).toLowerCase();

      if (type === 'radio') {
        const match = (nodes as HTMLInputElement[]).find((n) => n.value === entry.value);
        if (!match) { results.push({ selector, label, status: 'failed', reason: 'no option' }); continue; }
        match.checked = true; match.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (type === 'checkbox') {
        first.checked = /^(true|yes|on|1)$/i.test(entry.value); first.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        setNative(first as any, entry.value);
      }
      results.push({ selector, label, status: 'filled' });
    } catch (e) {
      results.push({ selector, label, status: 'failed', reason: String((e as Error)?.message ?? e) });
    }
  }
  return results;
}
```

- [ ] **Step 2: Write the test (jsdom)**

```ts
// tests/content/fill.test.ts
// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fillFields } from '../../src/content/fill';

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(
    join(process.cwd(), 'tests/fixtures/forms/greenhouse-application.html'), 'utf8');
});

describe('fillFields', () => {
  it('fills text/textarea, selects radios, skips blanks', () => {
    const results = fillFields({
      '#first_name': { value: 'Akansha' },
      '#custom_42': { value: 'Because mission.' },
      '[name="auth_radio"]': { value: 'yes' },
      '#gender': { value: '', flagged: 'sensitive' },
      '#missing': { value: 'x' },
    });
    expect((document.querySelector('#first_name') as HTMLInputElement).value).toBe('Akansha');
    expect((document.querySelector('#custom_42') as HTMLTextAreaElement).value).toContain('mission');
    expect((document.querySelector('input[name="auth_radio"][value="yes"]') as HTMLInputElement).checked).toBe(true);
    const status = (s: string) => results.find((r) => r.selector === s)?.status;
    expect(status('#first_name')).toBe('filled');
    expect(status('#gender')).toBe('skipped');
    expect(status('#missing')).toBe('failed');
  });
});
```

- [ ] **Step 3: Run tests, typecheck, commit**

```bash
npx vitest run tests/content/fill.test.ts   # expect: pass
npx tsc --noEmit
git add src/content/fill.ts tests/content/fill.test.ts
git commit -m "feat(sp3): self-contained filler + jsdom test"
```

---

## Task 7: File attach (content)

**Files:**
- Create: `src/content/attach.ts`

> Note: `DataTransfer` is unavailable in jsdom, so this module is verified by review + live E2E (Task 9), not a unit test. Keep it small and self-contained.

- [ ] **Step 1: Write the self-contained attacher**

```ts
// Self-contained: injected via executeScript({ func: attachFile, args: [arg] }).
// No imports. Decision tree: real file input -> DataTransfer; else drop zone ->
// synthetic drop; else report 'manual'. arg.base64 is the PDF; kind is resume|cover.

export function attachFile(arg: { kind: 'resume' | 'cover'; fileName: string; base64: string; inputSelector?: string }):
  { kind: 'resume' | 'cover'; status: 'attached' | 'manual'; method?: 'input' | 'drop'; reason?: string } {

  const toFile = (): File => {
    const bin = atob(arg.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], arg.fileName, { type: 'application/pdf' });
  };

  try {
    const file = toFile();

    // 1. Real file input (explicit selector, else first resume-ish file input).
    const input = (arg.inputSelector ? document.querySelector(arg.inputSelector) : null)
      as HTMLInputElement | null
      ?? (Array.from(document.querySelectorAll('input[type="file"]')) as HTMLInputElement[])
        .find((i) => new RegExp(arg.kind === 'cover' ? 'cover' : 'resume|cv', 'i').test(`${i.name} ${i.id}`))
      ?? (document.querySelector('input[type="file"]') as HTMLInputElement | null);

    if (input) {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      if (input.files.length > 0) return { kind: arg.kind, status: 'attached', method: 'input' };
    }

    // 2. Drop zone.
    const zone = document.querySelector('[data-drop], .dropzone, [class*="drop" i]') as HTMLElement | null;
    if (zone) {
      const dt = new DataTransfer();
      dt.items.add(file);
      for (const t of ['dragenter', 'dragover', 'drop'] as const) {
        zone.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
      }
      const fileInputNow = document.querySelector('input[type="file"]') as HTMLInputElement | null;
      if (fileInputNow?.files?.length) return { kind: arg.kind, status: 'attached', method: 'drop' };
    }

    // 3. Manual fallback.
    return { kind: arg.kind, status: 'manual', reason: 'no programmatic target accepted the file' };
  } catch (e) {
    return { kind: arg.kind, status: 'manual', reason: String((e as Error)?.message ?? e) };
  }
}
```

- [ ] **Step 2: Typecheck, build, commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
git add src/content/attach.ts
git commit -m "feat(sp3): self-contained file-attach with manual fallback"
```

---

## Task 8: Fill coordinator + permissions + message wiring

**Files:**
- Create: `src/background/fill-coordinator.ts`
- Modify: `src/shared/types.ts` (Message union)
- Modify: `src/background/index.ts` (handlers)
- Modify: `manifest.json` (optional_host_permissions)

- [ ] **Step 1: Add optional host permissions to the manifest**

Modify `manifest.json` — add this key (keep existing `permissions` with `activeTab`/`scripting`):

```json
  "optional_host_permissions": ["https://*/*"],
```

- [ ] **Step 2: Write the coordinator**

```ts
// src/background/fill-coordinator.ts
// Orchestrates the SP3 pipeline in the active tab: request per-site permission,
// inject detect -> read -> (map in background) -> fill -> attach, assemble a
// FillReport. Never clicks submit.

import { createLogger } from '../shared/logger';
import { mapFields } from './form-mapper';
import { detectForm } from '../content/detect';
import { readForm } from '../content/read-form';
import { fillFields } from '../content/fill';
import { attachFile } from '../content/attach';
import type { MasterProfile, JobArtifact, FormSchema, ValueMap, FieldResult, AttachResult, FillReport } from '../shared/types';

const log = createLogger('fill');

async function inject<T>(tabId: number, func: (...a: any[]) => T, args: any[] = []): Promise<T> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: func as any, args });
  return res?.result as T;
}

export async function detectInTab(tabId: number, origin: string): Promise<{ isApplicationForm: boolean; formCount: number }> {
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) throw new Error('Permission to read this site was denied.');
  return inject(tabId, detectForm);
}

export async function fillApplicationPage(
  tabId: number,
  origin: string,
  profile: MasterProfile,
  artifact: JobArtifact,
  apiKey: string,
): Promise<FillReport> {
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) throw new Error('Permission to fill this site was denied.');

  const schema = await inject<FormSchema>(tabId, readForm);
  if (!schema?.fields?.length && !schema?.fileInputs?.length) throw new Error('No application form found on this page.');

  const valueMap: ValueMap = await mapFields(schema, profile, artifact, apiKey);
  const fieldResults = await inject<FieldResult[]>(tabId, fillFields, [valueMap]);

  const attachments: AttachResult[] = [];
  if (artifact.resumePdf) {
    const resumeInput = schema.fileInputs.find((fi) => /resume|cv/i.test(`${fi.label} ${fi.selector}`));
    attachments.push(await inject<AttachResult>(tabId, attachFile, [{ kind: 'resume', fileName: 'resume.pdf', base64: artifact.resumePdf, inputSelector: resumeInput?.selector }]));
  }
  if (artifact.coverPdf) {
    const coverInput = schema.fileInputs.find((fi) => /cover/i.test(`${fi.label} ${fi.selector}`));
    if (coverInput) attachments.push(await inject<AttachResult>(tabId, attachFile, [{ kind: 'cover', fileName: 'cover.pdf', base64: artifact.coverPdf, inputSelector: coverInput.selector }]));
  }

  // Bucket the field results using the valueMap flags.
  const flagOf = (sel: string) => valueMap[sel]?.flagged;
  const report: FillReport = {
    url: schema.url,
    filled: fieldResults.filter((r) => r.status === 'filled'),
    needsReview: fieldResults.filter((r) => flagOf(r.selector) === 'review'),
    sensitive: fieldResults.filter((r) => flagOf(r.selector) === 'sensitive'),
    unfillable: fieldResults.filter((r) => r.status === 'failed'),
    attachments,
  };
  log.debug('fill report', { filled: report.filled.length, review: report.needsReview.length, attach: attachments.length });
  return report;
}
```

- [ ] **Step 3: Add Message variants**

Modify `src/shared/types.ts` `Message` union — add (before `getDebug`):

```ts
  | { type: 'detectForm'; tabId: number; origin: string }
  | { type: 'fillPage'; tabId: number; origin: string; jobUrl: string }
```

- [ ] **Step 4: Wire handlers**

Modify `src/background/index.ts`:

Add imports near the other background imports:

```ts
import * as artifacts from './artifacts';
import { detectInTab, fillApplicationPage } from './fill-coordinator';
```

(If `artifacts` is already imported, don't duplicate it.) Add cases in `handle()` before `getDebug`:

```ts
    case 'detectForm':     return detectInTab(msg.tabId, msg.origin);
    case 'fillPage': {
      const { masterProfile } = await requireProfile();
      const artifact = await artifacts.getArtifact(msg.jobUrl);
      if (!artifact) throw new Error('No saved artifact for this job. Generate the resume/cover first.');
      return fillApplicationPage(msg.tabId, msg.origin, masterProfile, artifact, await requireApiKey());
    }
```

- [ ] **Step 5: Typecheck, build, commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
git add src/background/fill-coordinator.ts src/shared/types.ts src/background/index.ts manifest.json
git commit -m "feat(sp3): fill coordinator + per-site permission + message wiring"
```

---

## Task 9: Lever fixture + end-to-end manual verification

**Files:**
- Create: `tests/fixtures/forms/lever-application.html` (captured from a real Lever posting's apply page DOM)

- [ ] **Step 1: Capture a Lever application form fixture**

On a live Lever apply page (e.g. `jobs.lever.co/<company>/<id>/apply`), open DevTools and copy the `<form>` outerHTML into `tests/fixtures/forms/lever-application.html` (trim to the form; strip scripts). This gives a regression target for read-form/matchers.

- [ ] **Step 2: Add a Lever read-form smoke test**

```ts
// tests/content/read-form.lever.test.ts
// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readForm } from '../../src/content/read-form';

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(
    join(process.cwd(), 'tests/fixtures/forms/lever-application.html'), 'utf8');
});

describe('readForm (Lever fixture)', () => {
  it('finds name + email + a file input', () => {
    const { fields, fileInputs } = readForm();
    expect(fields.some((f) => /name/i.test(f.label))).toBe(true);
    expect(fields.some((f) => f.type === 'email' || /email/i.test(f.label))).toBe(true);
    expect(fileInputs.length).toBeGreaterThanOrEqual(1);
  });
});
```

Run: `npx vitest run tests/content/read-form.lever.test.ts` → expect pass. Adjust selectors in `read-form.ts` only if the Lever DOM reveals a gap.

- [ ] **Step 3: Manual E2E checklist (live)**

Reload the unpacked extension at `chrome://extensions`. For a saved `JobArtifact` (generate one in the SP2 document-review view first), then via a temporary debug trigger or the future SP4 UI, send `fillPage` with the active tab on a live **Greenhouse** and a live **Lever** application page. Confirm:

- [ ] Per-site permission prompt appears; granting proceeds, denying aborts cleanly.
- [ ] Name/email/phone/LinkedIn fill from the profile.
- [ ] The custom question + work-auth radio are answered; low-confidence ones flagged in the report.
- [ ] Gender/EEO + salary fields are left blank and listed under `sensitive`.
- [ ] Resume PDF attaches via the file input; if a site rejects it, the report says `manual`.
- [ ] No submit/apply button is ever clicked.
- [ ] Run full suite green: `npx vitest run && npx tsc --noEmit && node esbuild.config.mjs`.

- [ ] **Step 4: Commit**

```bash
git add tests/fixtures/forms/lever-application.html tests/content/read-form.lever.test.ts
git commit -m "test(sp3): Lever form fixture + read-form smoke test"
```

---

## Done criteria

On real Greenhouse and Lever application pages, the extension (after a per-site permission grant) fills canonical fields from the profile, answers custom questions with Claude (flagging low-confidence), leaves EEO/salary blank, attaches the SP2 resume/cover PDFs (or cleanly falls back to manual), and returns an accurate `FillReport` — **never auto-submitting**. The headless `detectForm`/`fillPage` messages are ready for SP4 to drive from the apply UI.

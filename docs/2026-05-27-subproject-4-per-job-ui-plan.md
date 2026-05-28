# Per-Job Orchestration UI (SP4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.
>
> **Supersedes** the provisional `docs/2026-05-26-subproject-4-per-job-ui-plan.md`. Authored from `docs/2026-05-27-subproject-4-per-job-ui-spec.md`.

**Goal:** The end-to-end per-job apply flow in the side panel — auto-Detect on known ATS hosts, Prepare, Review with editable text + Regenerate-that-preserves-edits, Fill the page → render PDFs + fill + attach, Report.

**Architecture:** Background `ats-state` listens to tab events, runs SP3 `detectForm` on known ATS hosts, broadcasts `TabState` via `chrome.runtime.sendMessage`. Panel `apply-controller` listens and routes the apply view (detect → review → report). `apply-orchestrator` composes SP2 (tailor/cover/JD/render) and SP3 (read/map/fill/attach). `PreparedJob` extends `JobArtifact` with the SP3 mapping context plus per-field dirty bits.

**Tech Stack:** TypeScript, esbuild, `chrome.tabs`/`scripting`/`permissions`/`runtime`, SP1–SP3 modules. Verification: `vitest + jsdom` for pure modules; live E2E for the full flow.

**Build approach:** functionality-first; tests deferred (no TDD) per project convention. Each task ends with `tsc` + build + (where applicable) vitest green and a commit.

---

## Conventions for every task

- `npx tsc --noEmit` → expect no output before each commit.
- `node esbuild.config.mjs` → expect exit 0 before each commit.
- `npx vitest run` where the task adds tests.
- `tests/` stays in tsc scope with `noUncheckedIndexedAccess: true`. Use `!` non-null assertions where needed — never weaken `tsconfig.json`.
- Message envelope is the existing `{ ok, data | error }` pattern (`send<T>()` in panel; `handle()` switch in `src/background/index.ts`).
- Background → panel broadcasts use `chrome.runtime.sendMessage({ kind: 'apply-event', event })`. The bg's `handle()` is NOT involved in broadcasts (it only services `Message` types). The panel subscribes via `chrome.runtime.onMessage`.
- Logger pattern: `import { createLogger } from '../shared/logger'; const log = createLogger('<scope>');`

---

## File structure

```
src/shared/
  apply-types.ts        TabState, PreparedJob, ApplyEvent, ApplyBroadcast, FillNowResult
  ats-hosts.ts          KNOWN_ATS_HOSTS + atsHostKind(url) + isKnownAts(url)
src/background/
  ats-state.ts          top-level tab listeners → detect on known ATS hosts (when permission held) → broadcast TabState; per-tab version counter
  apply-orchestrator.ts prepareApplication, regeneratePreparation, fillNow
  index.ts              + handlers: 'getTabState', 'prepareApplication', 'regeneratePreparation', 'fillNow'; + import './ats-state'
src/shared/types.ts     + new Message variants
src/panel/
  apply-controller.ts   subscribes to ApplyBroadcast; routes apply sub-view (detect|review|report); holds in-memory prepared state
  views/
    apply-detect.ts     Detect screen
    apply-review.ts     Review screen with dirty-bit edits + Regenerate
    apply-report.ts     Report screen
  views/main.ts         + "Apply on this page" button (keeps existing "Tailor for a job")
  app.ts                + 'apply' View + router; render goes through apply-controller
tests/
  shared/ats-hosts.test.ts
  background/apply-orchestrator.test.ts   (stubbed SP2/SP3/chrome deps)
```

---

## Task 1 — Apply types + ATS host list

**Files:**
- Create: `src/shared/apply-types.ts`
- Create: `src/shared/ats-hosts.ts`
- Create: `tests/shared/ats-hosts.test.ts`

- [ ] **Step 1: Create `src/shared/apply-types.ts`**

```ts
// SP4 apply-flow types. PreparedJob extends SP2's JobArtifact with the SP3
// mapping context and per-field dirty bits (used for Regenerate-preserves-edits).
// ApplyBroadcast is the envelope the background uses for runtime.sendMessage
// pushes to the panel; the panel filters by `kind === 'apply-event'`.

import type { JobArtifact, ValueMap, FormSchema, FillReport } from './types';

export type TabState =
  | { kind: 'unknown';      tabId: number; url?: string }
  | { kind: 'unsupported';  tabId: number; url: string; host: string }
  | { kind: 'checking';     tabId: number }
  | { kind: 'known-ats';    tabId: number; url: string; host: string; hasForm: boolean; jobTitle?: string };

export type DirtyPath = string; // e.g. "resume.summary", "resume.experience[0].bullets", "cover.body", "form.#email"

export type PreparedJob = JobArtifact & {
  valueMap: ValueMap;
  formSchema: FormSchema;
  preparedAt: string;                       // ISO
  edits: Record<DirtyPath, true>;
};

export type ApplyEvent =
  | { kind: 'tab-state'; state: TabState }
  | { kind: 'prepare-progress'; step: 'jd' | 'tailor' | 'cover' | 'read-form' | 'map' }
  | { kind: 'fill-progress';    step: 'render-pdfs' | 'fill' };

export type ApplyBroadcast = { kind: 'apply-event'; event: ApplyEvent };

export type FillNowResult = { artifact: PreparedJob; report: FillReport };
```

- [ ] **Step 2: Create `src/shared/ats-hosts.ts`**

```ts
// Closed list of ATS hosts we auto-detect on. Grown by code change (review-gated)
// — kept small so we never need <all_urls>. Add new entries here as we hit them.

export type AtsKind = 'greenhouse' | 'lever';

export const KNOWN_ATS_HOSTS: { kind: AtsKind; match: RegExp }[] = [
  { kind: 'greenhouse', match: /(^|\.)greenhouse\.io$/ },  // boards.greenhouse.io, job-boards.greenhouse.io
  { kind: 'lever',      match: /(^|\.)lever\.co$/ },       // jobs.lever.co
];

export function atsHostKind(url: string | undefined): AtsKind | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return KNOWN_ATS_HOSTS.find((h) => h.match.test(host))?.kind ?? null;
  } catch { return null; }
}

export function isKnownAts(url: string | undefined): boolean {
  return atsHostKind(url) !== null;
}
```

- [ ] **Step 3: Create `tests/shared/ats-hosts.test.ts`**

```ts
import { describe, it, expect } from 'vitest';
import { atsHostKind, isKnownAts } from '../../src/shared/ats-hosts';

describe('atsHostKind', () => {
  it('matches Greenhouse hostnames', () => {
    expect(atsHostKind('https://boards.greenhouse.io/snorkelai/jobs/123')).toBe('greenhouse');
    expect(atsHostKind('https://job-boards.greenhouse.io/snorkelai/jobs/123')).toBe('greenhouse');
  });
  it('matches Lever hostnames', () => {
    expect(atsHostKind('https://jobs.lever.co/example/abc')).toBe('lever');
  });
  it('returns null for unknown / malformed / missing URLs', () => {
    expect(atsHostKind('https://example.com/jobs/1')).toBeNull();
    expect(atsHostKind('not a url')).toBeNull();
    expect(atsHostKind(undefined)).toBeNull();
    expect(isKnownAts('https://example.com')).toBe(false);
  });
});
```

- [ ] **Step 4: Verify and commit**

```bash
npx vitest run tests/shared/ats-hosts.test.ts   # expect: pass
npx vitest run                                    # full suite still green
npx tsc --noEmit                                   # expect: no errors
git add src/shared/apply-types.ts src/shared/ats-hosts.ts tests/shared/ats-hosts.test.ts
git commit -m "feat(sp4): apply types + ATS host list"
```

---

## Task 2 — Background `ats-state` + `getTabState` message

**Files:**
- Create: `src/background/ats-state.ts`
- Modify: `src/shared/types.ts` (Message union)
- Modify: `src/background/index.ts` (import side-effect + handler)

- [ ] **Step 1: Create `src/background/ats-state.ts`**

```ts
// Listens to tab events at top-level (MV3 wakes the SW on each event). For known
// ATS hosts where we already hold the per-site permission, runs SP3 detectForm
// and broadcasts TabState. Per-tab version counter drops stale detects when the
// user fast-switches tabs. The panel subscribes via chrome.runtime.onMessage.

import { createLogger } from '../shared/logger';
import { atsHostKind } from '../shared/ats-hosts';
import { detectForm } from '../content/detect';
import type { TabState, ApplyBroadcast } from '../shared/apply-types';

const log = createLogger('ats-state');

const cache = new Map<number /* tabId */, TabState>();
const versions = new Map<number, number>();

function broadcast(state: TabState): void {
  const msg: ApplyBroadcast = { kind: 'apply-event', event: { kind: 'tab-state', state } };
  // Fire-and-forget; panel may not be open.
  chrome.runtime.sendMessage(msg).catch(() => { /* no receivers */ });
}

function set(tabId: number, next: TabState): void {
  cache.set(tabId, next);
  broadcast(next);
}

async function detectIn(tabId: number, url: string, host: string): Promise<void> {
  const ver = (versions.get(tabId) ?? 0) + 1;
  versions.set(tabId, ver);
  set(tabId, { kind: 'checking', tabId });
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: detectForm });
    if (versions.get(tabId) !== ver) return; // stale
    const r = res?.result as { isApplicationForm: boolean; formCount: number } | undefined;
    set(tabId, { kind: 'known-ats', tabId, url, host, hasForm: Boolean(r?.isApplicationForm) });
  } catch (e) {
    log.warn('detect failed', e);
    if (versions.get(tabId) !== ver) return;
    set(tabId, { kind: 'unsupported', tabId, url, host });
  }
}

export async function evaluateTab(tabId: number, url: string | undefined): Promise<void> {
  if (!url) { set(tabId, { kind: 'unknown', tabId }); return; }
  let host: string;
  try { host = new URL(url).hostname; } catch { set(tabId, { kind: 'unknown', tabId, url }); return; }
  if (!atsHostKind(url)) { set(tabId, { kind: 'unsupported', tabId, url, host }); return; }
  const origin = new URL(url).origin + '/*';
  const granted = await chrome.permissions.contains({ origins: [origin] }).catch(() => false);
  if (!granted) { set(tabId, { kind: 'unsupported', tabId, url, host }); return; }
  await detectIn(tabId, url, host);
}

export async function getCurrentTabState(): Promise<TabState> {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!active?.id) return { kind: 'unknown', tabId: -1 };
  const cached = cache.get(active.id);
  if (cached) return cached;
  await evaluateTab(active.id, active.url);
  return cache.get(active.id) ?? { kind: 'unknown', tabId: active.id };
}

// Top-level listeners so they re-register on every SW wake.
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  await evaluateTab(tabId, tab?.url);
});
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status === 'complete') void evaluateTab(tabId, tab.url);
});
chrome.permissions.onAdded.addListener(async () => {
  const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (active?.id) await evaluateTab(active.id, active.url);
});
log.info('ats-state listeners attached');
```

- [ ] **Step 2: Add `getTabState` variant to `Message` in `src/shared/types.ts`**

Locate the `Message` union (after `deleteArtifact` and `detectForm`/`fillPage` lines, before `getDebug`). Add this line BEFORE `| { type: 'getDebug' }`:

```ts
  | { type: 'getTabState' }
```

- [ ] **Step 3: Wire the handler in `src/background/index.ts`**

Add this import alongside the other background imports:

```ts
import './ats-state'; // side-effect: attaches tab listeners at top level
import { getCurrentTabState } from './ats-state';
```

In `handle()`, add a case BEFORE the `case 'getDebug':` line:

```ts
    case 'getTabState':    return getCurrentTabState();
```

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs                          # builds the new ats-state into background/index.js
npx vitest run                                    # full suite still green
git add src/background/ats-state.ts src/shared/types.ts src/background/index.ts
git commit -m "feat(sp4): ats-state tab listener + getTabState message"
```

---

## Task 3 — `PreparedJob` storage tolerance

**Files:**
- Modify: `src/background/artifacts.ts`

The existing `artifacts.ts` types its list as `JobArtifact[]`. SP4 stores `PreparedJob` (a superset) in the same slot. Widen the read path so old SP2-only artifacts (without `valueMap`/`formSchema`) load as a partial — callers can treat missing SP4 fields as "needs re-prepare".

- [ ] **Step 1: Update `src/background/artifacts.ts`**

Replace the file contents with:

```ts
// Per-job artifact storage: the tailored content + rendered resume/cover PDFs
// (base64) produced by the PDF pipeline. Stored as one `artifacts` list in
// chrome.storage.local, keyed by jobUrl (upsert replaces a prior run for the
// same job).
//
// As of SP4, the stored shape is PreparedJob (JobArtifact + SP3 mapping context
// + dirty bits). Old SP2-only records load as JobArtifact (the SP4 fields will
// be undefined); callers should re-prepare on read when valueMap is missing.

import type { JobArtifact } from '../shared/types';
import type { PreparedJob } from '../shared/apply-types';
import { createLogger } from '../shared/logger';

const log = createLogger('artifacts');
const KEY = 'artifacts';

type StoredArtifact = JobArtifact | PreparedJob;

async function readAll(): Promise<StoredArtifact[]> {
  const r = await chrome.storage.local.get(KEY);
  return (r[KEY] as StoredArtifact[] | undefined) ?? [];
}

async function writeAll(list: StoredArtifact[]): Promise<void> {
  await chrome.storage.local.set({ [KEY]: list });
}

/** Most-recent-first list of stored artifacts. */
export async function listArtifacts(): Promise<StoredArtifact[]> {
  const list = await readAll();
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getArtifact(jobUrl: string): Promise<StoredArtifact | null> {
  const list = await readAll();
  return list.find((a) => a.jobUrl === jobUrl) ?? null;
}

/** Insert or replace the artifact for its jobUrl. Returns the saved record. */
export async function saveArtifact<T extends StoredArtifact>(artifact: T): Promise<T> {
  const list = await readAll();
  const next = list.filter((a) => a.jobUrl !== artifact.jobUrl);
  next.push(artifact);
  await writeAll(next);
  log.debug('saved artifact', { jobUrl: artifact.jobUrl, total: next.length });
  return artifact;
}

export async function deleteArtifact(jobUrl: string): Promise<void> {
  const list = await readAll();
  await writeAll(list.filter((a) => a.jobUrl !== jobUrl));
  log.debug('deleted artifact', { jobUrl });
}
```

- [ ] **Step 2: Verify and commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
npx vitest run
git add src/background/artifacts.ts
git commit -m "feat(sp4): widen artifact storage to PreparedJob (back-compat with JobArtifact)"
```

---

## Task 4 — `apply-orchestrator.prepareApplication` + handler

**Files:**
- Create: `src/background/apply-orchestrator.ts`
- Modify: `src/shared/types.ts` (Message)
- Modify: `src/background/index.ts` (import + handler)
- Create: `tests/background/apply-orchestrator.test.ts`

- [ ] **Step 1: Create `src/background/apply-orchestrator.ts`**

```ts
// Composes the SP4 pipelines:
// - prepareApplication: fetch JD + tailor + cover + readForm + mapFields → save PreparedJob (no PDFs yet).
// - regeneratePreparation + fillNow: added in Task 5.
// All Claude calls / chrome.scripting calls / artifact writes flow through here.

import { createLogger } from '../shared/logger';
import * as storage from './storage';
import * as artifacts from './artifacts';
import { fetchJdFromActiveTab } from './jd-fetch';
import { tailorResume, writeCoverLetter } from './tailor';
import { mapFields } from './form-mapper';
import { readForm } from '../content/read-form';
import type { MasterProfile, DesignSpec, JobArtifact, FormSchema, ValueMap } from '../shared/types';
import type { PreparedJob, ApplyBroadcast } from '../shared/apply-types';

const log = createLogger('apply');

function broadcastProgress(step: 'jd' | 'tailor' | 'cover' | 'read-form' | 'map'): void {
  const msg: ApplyBroadcast = { kind: 'apply-event', event: { kind: 'prepare-progress', step } };
  chrome.runtime.sendMessage(msg).catch(() => { /* no receivers */ });
}

async function requireApiKey(): Promise<string> {
  const k = await storage.getApiKey();
  if (!k) throw new Error('No API key set.');
  return k;
}
async function requireProfile(): Promise<{ masterProfile: MasterProfile; designSpec: DesignSpec }> {
  const p = await storage.getProfile();
  if (!p) throw new Error('No master profile saved.');
  return p;
}

export async function prepareApplication(tabId: number, url: string): Promise<PreparedJob> {
  const { masterProfile } = await requireProfile();
  const apiKey = await requireApiKey();

  broadcastProgress('jd');
  const { jobTitle, jdText } = await fetchJdFromActiveTab();

  broadcastProgress('tailor');
  const tailorP = tailorResume(apiKey, masterProfile, jdText);
  broadcastProgress('cover');
  const coverP = writeCoverLetter(apiKey, masterProfile, jdText);

  broadcastProgress('read-form');
  const [readRes] = await chrome.scripting.executeScript({ target: { tabId }, func: readForm });
  const formSchema = readRes?.result as FormSchema;
  if (!formSchema) throw new Error('Could not read the application form on this page.');

  const [tailored, letterText] = await Promise.all([tailorP, coverP]);

  const draft: JobArtifact = {
    jobUrl: url, jobTitle, jdText,
    tailored, letterText,
    resumePdf: '', coverPdf: '',
    createdAt: new Date().toISOString(),
  };

  broadcastProgress('map');
  const valueMap: ValueMap = await mapFields(formSchema, masterProfile, draft, apiKey);

  const prepared: PreparedJob = {
    ...draft,
    valueMap, formSchema,
    preparedAt: draft.createdAt,
    edits: {},
  };
  await artifacts.saveArtifact(prepared);
  log.debug('prepared', { jobUrl: url, formFields: formSchema.fields.length });
  return prepared;
}
```

- [ ] **Step 2: Add Message variant to `src/shared/types.ts`**

Add this line in the `Message` union BEFORE `| { type: 'getDebug' }`:

```ts
  | { type: 'prepareApplication'; tabId: number; url: string }
```

- [ ] **Step 3: Wire handler in `src/background/index.ts`**

Add import alongside other background imports:

```ts
import { prepareApplication } from './apply-orchestrator';
```

Add case in `handle()` BEFORE `case 'getDebug':`:

```ts
    case 'prepareApplication': return prepareApplication(msg.tabId, msg.url);
```

- [ ] **Step 4: Add stubbed test `tests/background/apply-orchestrator.test.ts`**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/background/storage', () => ({
  getApiKey: vi.fn(async () => 'key'),
  getProfile: vi.fn(async () => ({
    masterProfile: {
      contact: { name: 'A', email: 'a@x', phone: '1', city: '', state: '', country: '' },
      links: { linkedin: '', github: '', website: '' },
      summary: 's', experience: [], education: [], skills: [], projects: [], certifications: [],
    },
    designSpec: { columns: 1, sectionOrder: [], fonts: { heading: '', body: '' }, sizes: { name: 1, heading: 1, body: 1 }, accentColor: '', margins: '' },
  })),
}));
vi.mock('../../src/background/artifacts', () => ({ saveArtifact: vi.fn(async (a) => a) }));
vi.mock('../../src/background/jd-fetch', () => ({
  fetchJdFromActiveTab: vi.fn(async () => ({ jobTitle: 'T', jdText: 'JD body' })),
}));
vi.mock('../../src/background/tailor', () => ({
  tailorResume: vi.fn(async () => ({ summary: 'tailored', experience: [], skills: ['S'] })),
  writeCoverLetter: vi.fn(async () => 'Dear team'),
}));
vi.mock('../../src/background/form-mapper', () => ({
  mapFields: vi.fn(async () => ({ '#email': { value: 'a@x', source: 'profile' } })),
}));

// Stub the chrome.scripting.executeScript path readForm goes through.
(globalThis as any).chrome = {
  scripting: { executeScript: vi.fn(async () => [{ result: { url: 'u', fields: [], fileInputs: [] } }]) },
  runtime:   { sendMessage: vi.fn(async () => {}) },
};

import { prepareApplication } from '../../src/background/apply-orchestrator';

describe('prepareApplication', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('composes jd → tailor + cover → readForm → mapFields → saves a PreparedJob', async () => {
    const prepared = await prepareApplication(42, 'https://job-boards.greenhouse.io/x/jobs/1');
    expect(prepared.jobUrl).toBe('https://job-boards.greenhouse.io/x/jobs/1');
    expect(prepared.jobTitle).toBe('T');
    expect(prepared.tailored.summary).toBe('tailored');
    expect(prepared.letterText).toBe('Dear team');
    expect(prepared.valueMap['#email']).toEqual({ value: 'a@x', source: 'profile' });
    expect(prepared.formSchema).toMatchObject({ url: 'u', fields: [], fileInputs: [] });
    expect(prepared.edits).toEqual({});
    expect(prepared.preparedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
```

- [ ] **Step 5: Verify and commit**

```bash
npx vitest run tests/background/apply-orchestrator.test.ts   # expect: pass
npx vitest run                                                  # full suite green
npx tsc --noEmit
node esbuild.config.mjs
git add src/background/apply-orchestrator.ts src/shared/types.ts src/background/index.ts tests/background/apply-orchestrator.test.ts
git commit -m "feat(sp4): prepareApplication orchestrator + handler + stubbed test"
```

---

## Task 5 — `regeneratePreparation` + `fillNow` + handlers

**Files:**
- Modify: `src/background/apply-orchestrator.ts`
- Modify: `src/shared/types.ts`
- Modify: `src/background/index.ts`

- [ ] **Step 1: Append to `src/background/apply-orchestrator.ts`** (after `prepareApplication`):

```ts
import { renderResumePdf, renderCoverPdf } from './pdf-renderer';
import { fillApplicationPage } from './fill-coordinator';
import type { FillNowResult, ApplyEvent } from '../shared/apply-types';
import type { TailoredResume } from '../shared/types';

function broadcastFillProgress(step: 'render-pdfs' | 'fill'): void {
  const event: ApplyEvent = { kind: 'fill-progress', step };
  chrome.runtime.sendMessage({ kind: 'apply-event', event }).catch(() => {});
}

// Helper: take `oldVal` if the dirty bit is set, otherwise `newVal`.
function keepIfDirty<T>(oldVal: T, newVal: T, dirty: boolean): T {
  return dirty ? oldVal : newVal;
}

/**
 * Re-runs Claude (tailor + cover + map). For any field the user has edited
 * (tracked in prior.edits), the prior value is preserved; everything else
 * takes the fresh Claude output. JD text and form schema are reused from prior
 * — re-fetching JD or re-reading the DOM is out of scope for v1.
 */
export async function regeneratePreparation(prior: PreparedJob): Promise<PreparedJob> {
  const { masterProfile } = await requireProfile();
  const apiKey = await requireApiKey();

  broadcastProgress('tailor');
  const tailorP = tailorResume(apiKey, masterProfile, prior.jdText);
  broadcastProgress('cover');
  const coverP = writeCoverLetter(apiKey, masterProfile, prior.jdText);

  const [freshTailored, freshLetter] = await Promise.all([tailorP, coverP]);

  // Merge tailored, respecting per-section dirty bits.
  const mergedTailored: TailoredResume = {
    summary: keepIfDirty(prior.tailored.summary, freshTailored.summary, !!prior.edits['resume.summary']),
    skills:  keepIfDirty(prior.tailored.skills,  freshTailored.skills,  !!prior.edits['resume.skills']),
    experience: prior.tailored.experience.map((priorRole, i) => {
      const fresh = freshTailored.experience.find((r) => r.company === priorRole.company && r.title === priorRole.title) ?? priorRole;
      return {
        ...priorRole,
        bullets: keepIfDirty(priorRole.bullets, fresh.bullets, !!prior.edits[`resume.experience[${i}].bullets`]),
      };
    }),
  };

  const mergedLetter = keepIfDirty(prior.letterText, freshLetter, !!prior.edits['cover.body']);

  broadcastProgress('map');
  const draft: JobArtifact = { ...prior, tailored: mergedTailored, letterText: mergedLetter };
  const freshValueMap: ValueMap = await mapFields(prior.formSchema, masterProfile, draft, apiKey);
  const mergedValueMap: ValueMap = {};
  for (const sel of Object.keys(freshValueMap)) {
    const dirty = !!prior.edits[`form.${sel}`];
    mergedValueMap[sel] = dirty && prior.valueMap[sel] ? prior.valueMap[sel]! : freshValueMap[sel]!;
  }

  const next: PreparedJob = {
    ...prior,
    tailored: mergedTailored,
    letterText: mergedLetter,
    valueMap: mergedValueMap,
    preparedAt: new Date().toISOString(),
    // edits is preserved — the user's edits remain "dirty" against the new baseline.
  };
  await artifacts.saveArtifact(next);
  return next;
}

/**
 * Render the resume + cover PDFs from the (possibly edited) prepared job, save
 * the artifact with rendered PDFs, then call SP3 fillApplicationPage. Returns
 * { artifact, report }. Never clicks submit.
 */
export async function fillNow(tabId: number, url: string, prior: PreparedJob): Promise<FillNowResult> {
  const { masterProfile, designSpec } = await requireProfile();
  const apiKey = await requireApiKey();
  const origin = new URL(url).origin + '/*';

  broadcastFillProgress('render-pdfs');
  const [resumePdf, coverPdf] = await Promise.all([
    renderResumePdf(masterProfile, prior.tailored, designSpec),
    renderCoverPdf(masterProfile, prior.letterText, designSpec),
  ]);

  const artifact: PreparedJob = { ...prior, resumePdf, coverPdf };
  await artifacts.saveArtifact(artifact);

  broadcastFillProgress('fill');
  const report = await fillApplicationPage(tabId, origin, masterProfile, artifact, apiKey);
  return { artifact, report };
}
```

- [ ] **Step 2: Add Message variants to `src/shared/types.ts`** (before `getDebug`):

```ts
  | { type: 'regeneratePreparation'; prior: PreparedJob }
  | { type: 'fillNow'; tabId: number; url: string; prior: PreparedJob }
```

You will need to import `PreparedJob` at the top of `types.ts`:

```ts
import type { PreparedJob } from './apply-types';
```

- [ ] **Step 3: Wire handlers in `src/background/index.ts`**

Update the orchestrator import:

```ts
import { prepareApplication, regeneratePreparation, fillNow } from './apply-orchestrator';
```

Add cases in `handle()` before `case 'getDebug':`:

```ts
    case 'regeneratePreparation': return regeneratePreparation(msg.prior);
    case 'fillNow':               return fillNow(msg.tabId, msg.url, msg.prior);
```

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
npx vitest run                                  # 18+ tests still passing
git add src/background/apply-orchestrator.ts src/shared/types.ts src/background/index.ts
git commit -m "feat(sp4): regeneratePreparation (preserves edits) + fillNow + handlers"
```

---

## Task 6 — Apply controller + 'apply' View + router + Home button

**Files:**
- Create: `src/panel/apply-controller.ts`
- Modify: `src/panel/app.ts`
- Modify: `src/panel/views/main.ts`

- [ ] **Step 1: Create `src/panel/apply-controller.ts`**

```ts
// SP4 apply-flow controller. Owns the apply sub-view state (detect|review|report),
// subscribes to background ApplyBroadcasts (tab-state, prepare-progress,
// fill-progress), and renders one of the three apply views.
//
// Apply views (Tasks 7-9) are pure renderers: they get the controller's current
// state + a handlers object and render into a root element. The controller is
// the only place that talks to the background.

import { send, navigate } from './app';
import { renderDetect } from './views/apply-detect';
import { renderReview } from './views/apply-review';
import { renderReport } from './views/apply-report';
import { createLogger } from '../shared/logger';
import type { TabState, PreparedJob, ApplyBroadcast, FillNowResult } from '../shared/apply-types';
import type { FillReport, StoredProfile } from '../shared/types';

const log = createLogger('apply-ctl');

type SubView = 'detect' | 'review' | 'report' | 'loading';

type State = {
  sub: SubView;
  tab: TabState | null;
  prepared: PreparedJob | null;
  report: FillReport | null;
  progress: string | null;       // human label like "tailoring resume…"
  error: string | null;
};

const PROGRESS_LABELS: Record<string, string> = {
  jd: 'Reading the job description…',
  tailor: 'Tailoring your resume…',
  cover: 'Writing the cover letter…',
  'read-form': 'Reading the application form…',
  map: 'Drafting form answers…',
  'render-pdfs': 'Rendering PDFs…',
  fill: 'Filling the page…',
};

let state: State = { sub: 'loading', tab: null, prepared: null, report: null, progress: null, error: null };
let root: HTMLElement | null = null;
let listenerAttached = false;

function paint(): void {
  if (!root) return;
  root.innerHTML = '';
  if (state.error) {
    const p = document.createElement('p');
    p.className = 'error'; p.textContent = state.error;
    root.appendChild(p);
  }
  if (state.progress) {
    const p = document.createElement('p');
    p.className = 'spinner'; p.textContent = state.progress;
    root.appendChild(p);
    return;
  }
  switch (state.sub) {
    case 'loading': {
      const p = document.createElement('p'); p.className = 'spinner'; p.textContent = 'Loading…';
      root.appendChild(p); return;
    }
    case 'detect':
      renderDetect(root, state.tab, { onPrepare: handlePrepare, onCheckPage: handleCheckPage, onBack: () => navigate('main') });
      return;
    case 'review':
      renderReview(root, state.prepared!, {
        onFill: handleFill,
        onRegenerate: handleRegenerate,
        onBack: () => navigate('main'),
        onChange: (patch) => { state.prepared = { ...state.prepared!, ...patch } as PreparedJob; },
        onEdit: (path) => { state.prepared = { ...state.prepared!, edits: { ...state.prepared!.edits, [path]: true } } as PreparedJob; },
      });
      return;
    case 'report':
      renderReport(root, state.report!, { onReopen: () => { state.sub = 'review'; paint(); } });
      return;
  }
}

function setError(msg: string): void { state.error = msg; state.progress = null; paint(); }
function setProgress(msg: string | null): void { state.progress = msg; state.error = null; paint(); }

async function handlePrepare(): Promise<void> {
  if (state.tab?.kind !== 'known-ats') return;
  setProgress('Preparing application…');
  try {
    const prepared = await send<PreparedJob>({ type: 'prepareApplication', tabId: state.tab.tabId, url: state.tab.url });
    state.prepared = prepared; state.sub = 'review'; setProgress(null);
  } catch (e) { setError(String((e as Error).message)); }
}

async function handleRegenerate(): Promise<void> {
  if (!state.prepared) return;
  setProgress('Regenerating…');
  try {
    const next = await send<PreparedJob>({ type: 'regeneratePreparation', prior: state.prepared });
    state.prepared = next; setProgress(null);
  } catch (e) { setError(String((e as Error).message)); }
}

async function handleFill(): Promise<void> {
  if (!state.prepared || state.tab?.kind !== 'known-ats') return;
  setProgress('Filling the page…');
  try {
    const { artifact, report } = await send<FillNowResult>({ type: 'fillNow', tabId: state.tab.tabId, url: state.tab.url, prior: state.prepared });
    state.prepared = artifact; state.report = report; state.sub = 'report'; setProgress(null);
  } catch (e) { setError(String((e as Error).message)); }
}

async function handleCheckPage(): Promise<void> {
  // Panel context counts as a user gesture for chrome.permissions.request.
  const tab = state.tab;
  if (!tab || tab.kind === 'unknown') return;
  const url = (tab as { url?: string }).url;
  if (!url) return;
  try {
    const origin = new URL(url).origin + '/*';
    const granted = await chrome.permissions.request({ origins: [origin] });
    if (!granted) { setError('Permission to read this site was denied.'); return; }
    // bg's chrome.permissions.onAdded re-runs evaluateTab and will broadcast a new TabState.
    setProgress('Checking this page…');
  } catch (e) { setError(String((e as Error).message)); }
}

function onBroadcast(msg: unknown): void {
  if ((msg as ApplyBroadcast | undefined)?.kind !== 'apply-event') return;
  const event = (msg as ApplyBroadcast).event;
  if (event.kind === 'tab-state') {
    state.tab = event.state;
    state.error = null;
    state.progress = null;
    // If a known-ats with form is detected and we have a saved artifact for that URL, jump to review.
    if (event.state.kind === 'known-ats' && event.state.hasForm) {
      void hydrateFromCache(event.state.url).then(() => paint());
      return;
    }
    state.sub = 'detect'; paint();
  } else if (event.kind === 'prepare-progress') {
    setProgress(PROGRESS_LABELS[event.step] ?? 'Working…');
  } else if (event.kind === 'fill-progress') {
    setProgress(PROGRESS_LABELS[event.step] ?? 'Working…');
  }
}

async function hydrateFromCache(url: string): Promise<void> {
  const saved = await send<PreparedJob | null>({ type: 'getArtifact', jobUrl: url });
  if (saved && (saved as PreparedJob).valueMap) {
    state.prepared = saved as PreparedJob;
    state.sub = 'review';
  } else {
    state.sub = 'detect';
  }
}

export async function mountApply(rootEl: HTMLElement): Promise<void> {
  root = rootEl;
  state = { sub: 'loading', tab: null, prepared: null, report: null, progress: null, error: null };
  if (!listenerAttached) {
    chrome.runtime.onMessage.addListener((msg) => { onBroadcast(msg); });
    listenerAttached = true;
  }
  try {
    // Profile/api-key still required.
    const profile = await send<StoredProfile>({ type: 'getProfile' });
    if (!profile) { setError('Finish setup first (no master profile saved).'); return; }
    const tab = await send<TabState>({ type: 'getTabState' });
    state.tab = tab;
    if (tab.kind === 'known-ats' && tab.hasForm) await hydrateFromCache(tab.url);
    else state.sub = 'detect';
  } catch (e) {
    setError(String((e as Error).message));
    return;
  }
  paint();
  log.debug('apply mounted', state.sub);
}
```

- [ ] **Step 2: Wire 'apply' View in `src/panel/app.ts`**

Update the View union to include 'apply':

```ts
export type View = 'api-key' | 'resume' | 'review' | 'main' | 'settings' | 'documents' | 'apply';
```

Add the import alongside the other view imports:

```ts
import { mountApply } from './apply-controller';
```

Add a case in the `render()` switch:

```ts
    case 'apply':    void mountApply(view); break;
```

- [ ] **Step 3: Add "Apply on this page" button in `src/panel/views/main.ts`**

Replace the existing tailor row with two buttons (keep "Tailor for a job"):

```ts
      <div class="row"><button id="apply" class="btn primary">Apply on this page</button></div>
      <div class="row" style="margin-top:8px"><button id="tailor" class="btn ghost">Tailor for a job (paste JD)</button></div>
```

And in the JS:

```ts
  root.querySelector<HTMLButtonElement>('#apply')!.onclick = () => navigate('apply');
  root.querySelector<HTMLButtonElement>('#tailor')!.onclick = () => navigate('documents');
```

- [ ] **Step 4: Verify and commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
npx vitest run
git add src/panel/apply-controller.ts src/panel/app.ts src/panel/views/main.ts
git commit -m "feat(sp4): apply-controller + 'apply' view + Home button"
```

(Apply views haven't been created yet — `tsc` will fail on the missing imports. **Do Tasks 7-9 in order** so each task's typecheck passes, OR commit Tasks 6-9 as a single commit if you prefer. Recommended: place a temporary stub for each view file first, then fill in the bodies in 7-9. The stub:)

```ts
// src/panel/views/apply-detect.ts (stub — body added in Task 7)
export function renderDetect(_root: HTMLElement, _tab: unknown, _handlers: unknown): void {
  _root.innerHTML = '<p>apply-detect placeholder</p>';
}
```
Same for `apply-review.ts` (`renderReview`) and `apply-report.ts` (`renderReport`). With stubs, Task 6 typechecks and commits cleanly.

---

## Task 7 — `apply-detect` view

**Files:**
- Modify: `src/panel/views/apply-detect.ts` (replace stub)

- [ ] **Step 1: Replace `src/panel/views/apply-detect.ts` with:**

```ts
// Detect screen — mockup APPLY:DETECT. Shows one of: form detected (Prepare),
// no form on this page, known ATS but permission needed, or unknown site.

import { escapeHtml } from '../../shared/inline-markup';
import type { TabState } from '../../shared/apply-types';

export type DetectHandlers = {
  onPrepare: () => void;
  onCheckPage: () => void;
  onBack: () => void;
};

export function renderDetect(root: HTMLElement, tab: TabState | null, h: DetectHandlers): void {
  const hostLine = (host: string) => `<div class="hint">${escapeHtml(host)}</div>`;
  const top = `<div class="top">
    <div class="logo">J</div><div class="brand">Job Pilot</div>
    <div class="right"><button id="back" class="btn ghost" style="width:auto;padding:6px 12px">Back</button></div>
  </div>`;

  let body = '';
  if (!tab || tab.kind === 'unknown') {
    body = `<div class="body">
      <h2>Open a job application page</h2>
      <p class="hint">Job Pilot detects application forms on supported job boards. Open a job posting in this tab, then come back.</p>
    </div>`;
  } else if (tab.kind === 'checking') {
    body = `<div class="body"><p class="spinner">Checking this page…</p></div>`;
  } else if (tab.kind === 'unsupported') {
    body = `<div class="body">
      <h2>Not auto-detected</h2>
      ${hostLine(tab.host)}
      <p class="hint">This site isn't one we recognize automatically (Greenhouse / Lever today). You can still ask Job Pilot to check it.</p>
      <div class="row"><button id="check" class="btn primary">Check this page</button></div>
    </div>`;
  } else if (tab.kind === 'known-ats' && !tab.hasForm) {
    body = `<div class="body">
      <h2>${escapeHtml(tab.host)} page detected</h2>
      <p class="hint">No application form on this URL. Open the apply page (often a "Apply" button on the posting).</p>
    </div>`;
  } else {
    const title = tab.jobTitle || 'this role';
    body = `<div class="body">
      <div class="banner"><span class="em">✓</span><div><b>Application form detected</b><br/>${escapeHtml(tab.host)} · ${escapeHtml(title)}</div></div>
      <p class="hint">I'll tailor your resume &amp; cover letter to this role, then prepare answers for the form. You review everything before anything is filled.</p>
      <div class="row"><button id="prepare" class="btn primary">✨ Prepare application</button></div>
      <p class="hint" style="text-align:center;margin-top:8px">Nothing is submitted automatically.</p>
    </div>`;
  }

  root.innerHTML = top + body;
  root.querySelector<HTMLButtonElement>('#back')?.addEventListener('click', h.onBack);
  root.querySelector<HTMLButtonElement>('#prepare')?.addEventListener('click', h.onPrepare);
  root.querySelector<HTMLButtonElement>('#check')?.addEventListener('click', h.onCheckPage);
}
```

- [ ] **Step 2: Verify and commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
npx vitest run
git add src/panel/views/apply-detect.ts
git commit -m "feat(sp4): apply-detect view"
```

---

## Task 8 — `apply-review` view (dirty bits + Regenerate + Fill)

**Files:**
- Modify: `src/panel/views/apply-review.ts` (replace stub)

The review screen mirrors the existing `document-review` editor (Task 6 of SP2) for the resume/cover, and adds a form-answers section. Edits flip per-path dirty bits via `onEdit`; the controller stores them in `state.prepared.edits`.

- [ ] **Step 1: Replace `src/panel/views/apply-review.ts` with:**

```ts
// Review screen — mockup APPLY:REVIEW. Editable summary, skills, per-role
// bullets, cover-letter body, and form answers (with confidence pills). Each
// edit calls onEdit(path) so the controller can record the dirty bit; Regenerate
// preserves edited paths.

import { buildResumeHtml } from '../../shared/resume-template';
import { escapeHtml } from '../../shared/inline-markup';
import type { PreparedJob } from '../../shared/apply-types';
import type { TailoredResume, ValueEntry } from '../../shared/types';

export type ReviewHandlers = {
  onFill: () => void;
  onRegenerate: () => void;
  onBack: () => void;
  onChange: (patch: Partial<PreparedJob>) => void;
  onEdit: (path: string) => void;
};

function answerPillHtml(entry: ValueEntry): string {
  if (entry.flagged === 'sensitive') return '<span class="pill warn">EEO · left blank</span>';
  if (entry.flagged === 'review')    return '<span class="pill warn">⚠ low confidence</span>';
  if (entry.source === 'ai')         return '<span class="pill ai">AI</span>';
  return '<span class="pill ok">auto</span>';
}

export function renderReview(root: HTMLElement, prepared: PreparedJob, h: ReviewHandlers): void {
  let tailored: TailoredResume = prepared.tailored;
  let letterText = prepared.letterText;
  const valueMap = { ...prepared.valueMap };

  const top = `<div class="top">
    <div class="logo">J</div><div class="brand">Job Pilot</div>
    <div class="right"><button id="back" class="btn ghost" style="width:auto;padding:6px 12px">Back</button></div>
  </div>`;

  const roleBlocks = tailored.experience.map((e, i) => `
    <label class="field">${escapeHtml(e.title)} — ${escapeHtml(e.company)} (bullets, one per line)
      <textarea data-edit="resume.experience[${i}].bullets" rows="4">${escapeHtml(e.bullets.join('\n'))}</textarea>
    </label>`).join('');

  const answersHtml = prepared.formSchema.fields.map((f) => {
    const entry = valueMap[f.selector] ?? { value: '', source: 'ai' as const };
    const inputId = `ans_${btoa(f.selector).replace(/=/g, '')}`;
    const inputType = f.type === 'textarea' ? 'textarea' : 'input';
    const valueAttr = inputType === 'input' ? `value="${escapeHtml(entry.value)}"` : '';
    const inner = inputType === 'textarea' ? `<textarea id="${inputId}" data-edit="form.${f.selector}" rows="3">${escapeHtml(entry.value)}</textarea>`
                                            : `<input id="${inputId}" data-edit="form.${f.selector}" ${valueAttr} />`;
    return `<div class="answer ${entry.flagged ? 'flag' : ''}">
      <div class="q">${answerPillHtml(entry)} ${escapeHtml(f.label || f.name)}</div>
      ${inner}
    </div>`;
  }).join('');

  root.innerHTML = `${top}<div class="body">
    <h2>Review &amp; edit</h2>
    <p class="hint">Edit any text — the preview updates live and matches the PDF exactly.</p>

    <div class="card"><h3>Resume preview</h3>
      <div class="preview-shell"><iframe id="preview" class="preview-frame" sandbox=""></iframe></div>
    </div>

    <div class="card"><h3>Resume</h3>
      <label class="field">Summary
        <textarea id="summary" data-edit="resume.summary" rows="4">${escapeHtml(tailored.summary)}</textarea>
      </label>
      <label class="field">Core skills (one per line, <code>**Label**: detail</code>)
        <textarea id="skills" data-edit="resume.skills" rows="5">${escapeHtml(tailored.skills.join('\n'))}</textarea>
      </label>
      ${roleBlocks}
    </div>

    <div class="card"><h3>Cover letter</h3>
      <label class="field">Body (blank line between paragraphs)
        <textarea id="letter" data-edit="cover.body" rows="8">${escapeHtml(letterText)}</textarea>
      </label>
    </div>

    <div class="card"><h3>Form answers</h3>${answersHtml || '<p class="hint">No form fields read from this page.</p>'}</div>

    <div class="row">
      <button id="regen" class="btn ghost">Regenerate (keeps your edits)</button>
      <button id="fill" class="btn primary">Fill the page →</button>
    </div>
    <p class="hint" style="text-align:center;margin-top:8px">Resume &amp; cover letter PDFs render on confirm.</p>
  </div>`;

  const el = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;

  function updatePreview(): void {
    const iframe = el<HTMLIFrameElement>('preview');
    // We don't have designSpec here — pass an empty default; the renderer uses sensible fallbacks.
    iframe.srcdoc = buildResumeHtml(
      { contact: { name: '', email: '', phone: '', city: '', state: '', country: '' }, links: { linkedin: '', github: '', website: '' }, summary: '', experience: [], education: [], skills: [], projects: [], certifications: [] },
      tailored,
      { columns: 1, sectionOrder: ['summary','skills','experience'], fonts: { heading: 'serif', body: 'serif' }, sizes: { name: 22, heading: 13, body: 10 }, accentColor: '#1a4f8a', margins: '0.55in' },
    );
  }
  updatePreview();

  // Wire all editable controls. Each writes back into local mutables, calls
  // onEdit(path) to flip the dirty bit, then onChange to push to the controller.
  el<HTMLTextAreaElement>('summary').oninput = (ev) => {
    tailored = { ...tailored, summary: (ev.target as HTMLTextAreaElement).value };
    h.onEdit('resume.summary'); h.onChange({ tailored }); updatePreview();
  };
  el<HTMLTextAreaElement>('skills').oninput = (ev) => {
    tailored = { ...tailored, skills: (ev.target as HTMLTextAreaElement).value.split('\n').map((s) => s.trim()).filter(Boolean) };
    h.onEdit('resume.skills'); h.onChange({ tailored }); updatePreview();
  };
  root.querySelectorAll<HTMLTextAreaElement>('textarea[data-edit^="resume.experience"]').forEach((ta) => {
    ta.oninput = () => {
      const m = /resume\.experience\[(\d+)\]/.exec(ta.dataset.edit ?? '');
      if (!m) return;
      const i = Number(m[1]);
      const newExp = tailored.experience.map((e, idx) => idx === i ? { ...e, bullets: ta.value.split('\n').map((s) => s.trim()).filter(Boolean) } : e);
      tailored = { ...tailored, experience: newExp };
      h.onEdit(`resume.experience[${i}].bullets`); h.onChange({ tailored }); updatePreview();
    };
  });
  el<HTMLTextAreaElement>('letter').oninput = (ev) => {
    letterText = (ev.target as HTMLTextAreaElement).value;
    h.onEdit('cover.body'); h.onChange({ letterText });
  };
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-edit^="form."]').forEach((ctrl) => {
    ctrl.oninput = () => {
      const path = ctrl.dataset.edit!;
      const sel = path.slice('form.'.length);
      valueMap[sel] = { ...(valueMap[sel] ?? { source: 'ai' as const, value: '' }), value: ctrl.value };
      h.onEdit(path); h.onChange({ valueMap });
    };
  });

  root.querySelector<HTMLButtonElement>('#back')!.onclick = h.onBack;
  root.querySelector<HTMLButtonElement>('#regen')!.onclick = h.onRegenerate;
  root.querySelector<HTMLButtonElement>('#fill')!.onclick = h.onFill;
}
```

- [ ] **Step 2: Add small style for `.answer`/`.q`/`.pill` (the document-review view already uses `.preview-shell`/`.preview-frame`/`.field` styles).**

Append to `src/panel/styles.css`:

```css
.answer { padding: 8px 0; border-top: 1px solid var(--line); }
.answer:first-child { border-top: 0; }
.answer .q { font-size: 12.5px; color: var(--muted); margin-bottom: 6px; }
.answer.flag .q { color: var(--warn); }
.pill { display: inline-block; font-size: 10.5px; padding: 1px 7px; border-radius: 99px; vertical-align: middle; margin-right: 4px; font-weight: 600; }
.pill.ok   { background: var(--ok-soft); color: var(--ok); }
.pill.ai   { background: var(--accent-soft); color: var(--accent); }
.pill.warn { background: var(--warn-soft); color: var(--warn); }
```

- [ ] **Step 3: Verify and commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
npx vitest run
git add src/panel/views/apply-review.ts src/panel/styles.css
git commit -m "feat(sp4): apply-review view with dirty-bit edits + Regenerate"
```

---

## Task 9 — `apply-report` view

**Files:**
- Modify: `src/panel/views/apply-report.ts` (replace stub)

- [ ] **Step 1: Replace `src/panel/views/apply-report.ts` with:**

```ts
// Report screen — mockup APPLY:FILL REPORT. Shows what was filled, what
// needs review, what's sensitive (blanked by design), unfillable rows, and
// the attachment results. Restates the no-submit invariant.

import { escapeHtml } from '../../shared/inline-markup';
import type { FillReport, FieldResult, AttachResult } from '../../shared/types';

export type ReportHandlers = { onReopen: () => void };

function row(icon: string, cls: 'ok' | 'warn', text: string): string {
  return `<div class="report-row"><span class="tick ${cls}">${icon}</span> ${escapeHtml(text)}</div>`;
}
function fieldLine(r: FieldResult, defaultMsg: string): string {
  const label = r.label || r.selector;
  return `${label}${r.reason ? ' — ' + r.reason : ''} (${defaultMsg})`;
}
function attachLine(a: AttachResult): string {
  if (a.status === 'attached') return `${a.kind === 'resume' ? 'Resume' : 'Cover letter'} attached (${a.method ?? 'input'})`;
  return `${a.kind === 'resume' ? 'Resume' : 'Cover letter'} — attach manually${a.reason ? ` (${a.reason})` : ''}`;
}

export function renderReport(root: HTMLElement, report: FillReport, h: ReportHandlers): void {
  const filledRows   = row('✓', 'ok',   `${report.filled.length} fields filled`);
  const attachRows   = report.attachments.map((a) => row(a.status === 'attached' ? '✓' : '!', a.status === 'attached' ? 'ok' : 'warn', attachLine(a))).join('');
  const reviewRows   = report.needsReview.map((r) => row('!', 'warn', fieldLine(r, 'needs your review'))).join('');
  const sensitiveRows = report.sensitive.map((r) => row('!', 'warn', fieldLine(r, 'EEO — your input'))).join('');
  const failRows     = report.unfillable.map((r) => row('!', 'warn', fieldLine(r, 'unfillable'))).join('');

  root.innerHTML = `<div class="top">
    <div class="logo">J</div><div class="brand">Job Pilot</div>
  </div>
  <div class="body">
    <h2>Filled — your turn to submit</h2>
    <p class="hint">I filled what I could. Review the page, fix anything flagged, then click the site's Submit button yourself.</p>
    <div class="card"><h3>Result</h3>
      ${filledRows}
      ${attachRows}
      ${reviewRows}
      ${sensitiveRows}
      ${failRows}
    </div>
    <div class="banner"><span class="em">👀</span><div>Job Pilot never submits for you. Review and submit on the page when ready.</div></div>
    <div class="row"><button id="reopen" class="btn ghost">Re-open review</button></div>
  </div>`;

  root.querySelector<HTMLButtonElement>('#reopen')!.onclick = h.onReopen;
}
```

- [ ] **Step 2: Append minimal styles for `.report-row`/`.tick` to `src/panel/styles.css`**

```css
.report-row { display: flex; gap: 10px; align-items: center; font-size: 13px; padding: 6px 0; border-top: 1px solid var(--line); }
.report-row:first-child { border-top: 0; }
.tick { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 11px; color: #fff; }
.tick.ok { background: var(--ok); }
.tick.warn { background: var(--warn); }
```

- [ ] **Step 3: Verify and commit**

```bash
npx tsc --noEmit
node esbuild.config.mjs
npx vitest run                  # full suite still green
git add src/panel/views/apply-report.ts src/panel/styles.css
git commit -m "feat(sp4): apply-report view"
```

---

## Task 10 — End-to-end live verification + Lever fixture (subsumes SP3.9)

This task has no new code; it's the live walkthrough that exercises the whole stack.

- [ ] **Step 1: Capture a Lever apply-form fixture**

On a live Lever apply page (e.g. `jobs.lever.co/<company>/<id>/apply`), open DevTools and copy the `<form>` outerHTML into `tests/fixtures/forms/lever-application.html` (trim to the form; strip scripts). Add a small read-form smoke test mirroring the Greenhouse one:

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
  it('finds name + email + at least one file input', () => {
    const { fields, fileInputs } = readForm();
    expect(fields.some((f) => /name/i.test(f.label))).toBe(true);
    expect(fields.some((f) => f.type === 'email' || /email/i.test(f.label))).toBe(true);
    expect(fileInputs.length).toBeGreaterThanOrEqual(1);
  });
});
```

Run `npx vitest run tests/content/read-form.lever.test.ts` → expect pass. If the Lever DOM reveals a gap, fix `read-form.ts` (do not weaken the test).

- [ ] **Step 2: Live E2E checklist**

Reload the unpacked extension at `chrome://extensions`. With API key + master profile saved:

- [ ] Open a Greenhouse apply page in a tab; open the side panel; Home → **Apply on this page**. Confirm the **Detect** screen appears with the job title.
- [ ] Click **Prepare application**; progress messages flow ("Reading the JD…", "Tailoring…", etc.); arrive at the **Review** screen.
- [ ] Edit the summary, a bullet, and one form answer.
- [ ] Click **Regenerate**; confirm your three edits are preserved while other fields update.
- [ ] Click **Fill the page →**; confirm the page fills, the resume PDF attaches (or report shows "manual" cleanly), and you land on the **Report** screen.
- [ ] Confirm **submit/apply is never clicked**.
- [ ] Repeat on a Lever apply page.
- [ ] Open an unknown site; confirm "Check this page" appears; clicking it triggers the per-site permission prompt and (on grant) re-runs detect.
- [ ] Open Home; the **Tailor for a job** entry point still opens the existing `documents` view and works as before.

- [ ] **Step 3: Commit (only if anything was changed during the walkthrough; otherwise skip).**

```bash
git add tests/fixtures/forms/lever-application.html tests/content/read-form.lever.test.ts
git commit -m "test(sp4): Lever form fixture + smoke test"
```

---

## Done criteria (mirror of spec §11)

A user can land on a Greenhouse or Lever application page and, from the side panel, **Apply on this page** → **Prepare** → **Review and edit** (with **Regenerate-preserves-edits**) → **Fill the page** → **Report**, with a per-site permission grant for unknown hosts and **never an auto-submit**. The pre-existing "Tailor for a job" entry point continues to work. Everything runs client-side.

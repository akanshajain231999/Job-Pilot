# Sub-project 1 — Setup + Master Profile · Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the one-time setup flow — API key → resume + links → Claude parses a structured master profile + designSpec → review/edit → persist — on a clean MV3 foundation.

**Architecture:** Chrome MV3 side-panel extension. Panel (UI) ↔ background service worker (Claude calls + storage) over `chrome.runtime` messages. The resume PDF is sent to Claude as a base64 document block; Claude returns strict JSON. Fully client-side, BYO Anthropic key.

**Tech Stack:** TypeScript, esbuild, `chrome.storage.local`, Anthropic Messages API (PDF input). No test framework work in this sub-project — **functionality first, tests deferred** (per project direction; this intentionally overrides the skill's TDD default).

**Spec:** `docs/2026-05-26-subproject-1-setup-master-profile-spec.md`
**Design:** `docs/2026-05-25-ai-job-application-architecture.md`
**UI reference:** `docs/ui-mockup.html`

**Per-task loop (no TDD):** implement → `npm run typecheck` → `npm run build` → load `dist/` unpacked in Chrome and observe → commit.

---

## File structure

```
manifest.json                       (rewrite — MV3, side panel, anthropic host)
esbuild.config.mjs                  (rewrite — SP1 entry points, no pdfjs/content)
src/
  shared/
    types.ts                        MasterProfile, DesignSpec, Links, ParsedResume, Message, PushEvent
    logger.ts                       runtime-toggleable console logger + debug flag
    prompts.ts                      buildParsePrompt()
  background/
    storage.ts                      typed chrome.storage.local wrapper
    anthropic-client.ts             callClaude (text+PDF), callClaudeJson, validateKey
    profile-parser.ts               base64 PDF → ParsedResume (orchestrates prompt+client)
    index.ts                        message router + panel port + debug init
  panel/
    index.html                      shell
    styles.css                      modern UI, light+dark via prefers-color-scheme
    app.ts                          boot, routing, port wiring, theme
    views/
      setup-api-key.ts              Screen 1
      setup-resume.ts               Screen 2 (PDF→base64 + links)
      profile-form.ts               shared editable master-profile fields
      setup-review.ts               Screen 3 (uses profile-form)
      main.ts                       placeholder Main
      settings.ts                   debug toggle + key/profile summary
```

---

## Task 0: Branch + scaffolding

**Files:**
- Create branch
- Rewrite: `manifest.json`, `esbuild.config.mjs`
- Create: `src/panel/index.html`, empty `src/background/index.ts`, `src/panel/app.ts`, `src/panel/styles.css`

- [ ] **Step 1: Create a feature branch** (we're on `main`)

```bash
git checkout -b feat/setup-master-profile
```

- [ ] **Step 2: Rewrite `manifest.json`**

```json
{
  "manifest_version": 3,
  "name": "Job Pilot",
  "version": "0.1.0",
  "description": "AI-driven job application assistant — tailor your resume, write cover letters, and fill any application form.",
  "permissions": ["sidePanel", "storage", "scripting", "activeTab", "tabs"],
  "host_permissions": ["https://api.anthropic.com/*"],
  "background": { "service_worker": "background/index.js", "type": "module" },
  "side_panel": { "default_path": "panel/index.html" },
  "action": { "default_title": "Job Pilot", "default_icon": { "16": "icons/icon16.png", "48": "icons/icon48.png", "128": "icons/icon128.png" } },
  "icons": { "16": "icons/icon16.png", "48": "icons/icon48.png", "128": "icons/icon128.png" },
  "minimum_chrome_version": "114"
}
```

- [ ] **Step 3: Rewrite `esbuild.config.mjs`** (drop deleted entry points and pdfjs copy)

```js
import esbuild from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

const watch = process.argv.includes('--watch');

const entryPoints = {
  'background/index': 'src/background/index.ts',
  'panel/app':        'src/panel/app.ts',
};

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });

const ctx = await esbuild.context({
  entryPoints, bundle: true, format: 'esm', target: 'chrome114',
  outdir: 'dist', sourcemap: true, logLevel: 'info',
});

await cp('manifest.json', 'dist/manifest.json');
await cp('src/panel/index.html', 'dist/panel/index.html');
await cp('src/panel/styles.css', 'dist/panel/styles.css');
await cp('icons', 'dist/icons', { recursive: true });

if (watch) { await ctx.watch(); console.log('esbuild watching...'); }
else { await ctx.rebuild(); await ctx.dispose(); }
```

- [ ] **Step 4: Create `src/panel/index.html`**

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Job Pilot</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div id="app"></div>
  <script type="module" src="app.js"></script>
</body>
</html>
```

- [ ] **Step 5: Create placeholder `src/background/index.ts` and `src/panel/app.ts`**

```ts
// src/background/index.ts
console.log('[JobPilot][bg] service worker booted');
```

```ts
// src/panel/app.ts
document.getElementById('app')!.textContent = 'Job Pilot — booting…';
```

- [ ] **Step 6: Create minimal `src/panel/styles.css`** (replaced fully in Task 3)

```css
:root { color-scheme: light dark; }
body { margin: 0; font-family: system-ui, sans-serif; }
```

- [ ] **Step 7: Build and load**

Run: `npm run build`
Expected: builds with no errors; `dist/` contains `manifest.json`, `background/index.js`, `panel/app.js`, `panel/index.html`, `panel/styles.css`, `icons/`.
Then in Chrome: `chrome://extensions` → Developer mode → Load unpacked → select `dist/`. Open the side panel (click the toolbar icon) → shows "Job Pilot — booting…".

- [ ] **Step 8: Commit**

```bash
git add manifest.json esbuild.config.mjs src/
git commit -m "chore: scaffold clean MV3 side-panel extension

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 1: Shared types

**Files:**
- Create: `src/shared/types.ts`

- [ ] **Step 1: Write `src/shared/types.ts`**

```ts
export type MasterProfile = {
  contact: {
    name: string; email: string; phone: string;
    city: string; state: string; country: string;
  };
  links: { linkedin: string; github: string; website: string };
  summary: string;
  experience: { company: string; title: string; start: string; end: string; bullets: string[] }[];
  education: { school: string; degree: string; field: string; start: string; end: string }[];
  skills: string[];
  projects: { name: string; description: string; link: string }[];
  certifications: string[];
};

export type DesignSpec = {
  columns: 1 | 2;
  sectionOrder: string[];
  fonts: { heading: string; body: string };
  sizes: { name: number; heading: number; body: number };
  accentColor: string;
  margins: string;
};

export type ParsedResume = { masterProfile: MasterProfile; designSpec: DesignSpec };

export type Message =
  | { type: 'getApiKey' }
  | { type: 'setApiKey'; apiKey: string }
  | { type: 'validateApiKey'; apiKey: string }
  | { type: 'getProfile' }
  | { type: 'saveProfile'; masterProfile: MasterProfile; designSpec: DesignSpec }
  | { type: 'parseResume'; pdfBase64: string }
  | { type: 'getDebug' }
  | { type: 'setDebug'; on: boolean };

export type ValidateResult = { ok: true } | { ok: false; error: string };
export type StoredProfile = { masterProfile: MasterProfile; designSpec: DesignSpec } | null;

export function emptyProfile(): MasterProfile {
  return {
    contact: { name: '', email: '', phone: '', city: '', state: '', country: '' },
    links: { linkedin: '', github: '', website: '' },
    summary: '', experience: [], education: [], skills: [], projects: [], certifications: [],
  };
}

export function emptyDesignSpec(): DesignSpec {
  return {
    columns: 1, sectionOrder: ['summary', 'experience', 'education', 'skills'],
    fonts: { heading: 'Helvetica', body: 'Helvetica' },
    sizes: { name: 22, heading: 13, body: 10 },
    accentColor: '#5b5bf6', margins: '0.75in',
  };
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: PASS (no errors).

- [ ] **Step 3: Commit**

```bash
git add src/shared/types.ts
git commit -m "feat(types): MasterProfile, DesignSpec, message contracts

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 2: Logger + debug mode

**Files:**
- Create: `src/shared/logger.ts`

- [ ] **Step 1: Write `src/shared/logger.ts`**

```ts
// Runtime-toggleable logger. debug()/info() print only when debug mode is on;
// warn()/error() always print. Flag persists in chrome.storage.local under DEBUG_KEY
// and is mirrored synchronously so log calls stay sync. Safe in any extension context.

const LOG_PREFIX = '[JobPilot]';
export const DEBUG_KEY = 'debugMode';
let debugEnabled = false;

export function isDebug(): boolean { return debugEnabled; }
export function setDebug(on: boolean): void { debugEnabled = on; }

export async function initDebugFromStorage(): Promise<void> {
  try {
    const r = await chrome.storage.local.get(DEBUG_KEY);
    debugEnabled = Boolean(r[DEBUG_KEY]);
  } catch { /* storage unavailable */ }
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && DEBUG_KEY in changes) debugEnabled = Boolean(changes[DEBUG_KEY].newValue);
    });
  } catch { /* ignore */ }
}

const tag = (scope: string) => `${LOG_PREFIX}[${scope}]`;

export function createLogger(scope: string) {
  return {
    debug: (...a: unknown[]) => { if (debugEnabled) console.debug(tag(scope), ...a); },
    info:  (...a: unknown[]) => { if (debugEnabled) console.log(tag(scope), ...a); },
    warn:  (...a: unknown[]) => console.warn(tag(scope), ...a),
    error: (...a: unknown[]) => console.error(tag(scope), ...a),
  };
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add src/shared/logger.ts
git commit -m "feat(logger): runtime-toggleable debug logging

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 3: Storage wrapper

**Files:**
- Create: `src/background/storage.ts`

- [ ] **Step 1: Write `src/background/storage.ts`**

```ts
import type { MasterProfile, DesignSpec, StoredProfile } from '../shared/types';

async function get<T>(key: string): Promise<T | null> {
  const r = await chrome.storage.local.get(key);
  return (r[key] as T | undefined) ?? null;
}
async function set<T>(key: string, value: T): Promise<void> {
  await chrome.storage.local.set({ [key]: value });
}

export const getApiKey = () => get<string>('apiKey');
export const setApiKey = (k: string) => set('apiKey', k);

export async function getProfile(): Promise<StoredProfile> {
  const masterProfile = await get<MasterProfile>('masterProfile');
  const designSpec = await get<DesignSpec>('designSpec');
  if (!masterProfile || !designSpec) return null;
  return { masterProfile, designSpec };
}
export async function saveProfile(masterProfile: MasterProfile, designSpec: DesignSpec): Promise<void> {
  await set('masterProfile', masterProfile);
  await set('designSpec', designSpec);
}

export const getDebug = async () => (await get<boolean>('debugMode')) ?? false;
export const setDebugMode = (on: boolean) => set('debugMode', on);
```

- [ ] **Step 2: Typecheck** — Run: `npm run typecheck` → PASS.

- [ ] **Step 3: Commit**

```bash
git add src/background/storage.ts
git commit -m "feat(storage): typed chrome.storage.local wrapper

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 4: Anthropic client (text + PDF + validate)

**Files:**
- Create: `src/background/anthropic-client.ts`

- [ ] **Step 1: Write `src/background/anthropic-client.ts`**

```ts
import { createLogger } from '../shared/logger';
import type { ValidateResult } from '../shared/types';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';
export const MODEL = 'claude-sonnet-4-6';
const log = createLogger('claude');

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'document'; source: { type: 'base64'; media_type: 'application/pdf'; data: string } };

export type CallArgs = {
  apiKey: string;
  prompt: string;
  pdfBase64?: string;
  model?: string;
  maxTokens?: number;
};

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export async function callClaude(args: CallArgs): Promise<string> {
  const content: ContentBlock[] = [];
  if (args.pdfBase64) {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: args.pdfBase64 } });
  }
  content.push({ type: 'text', text: args.prompt });

  const body = JSON.stringify({
    model: args.model ?? MODEL,
    max_tokens: args.maxTokens ?? 4096,
    messages: [{ role: 'user', content }],
  });
  const headers = {
    'content-type': 'application/json',
    'x-api-key': args.apiKey,
    'anthropic-version': API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };

  const delays = [1000, 2000, 4000];
  log.debug('request', { model: args.model ?? MODEL, hasPdf: Boolean(args.pdfBase64), promptChars: args.prompt.length });
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    const res = await fetch(API_URL, { method: 'POST', headers, body });
    if (res.ok) {
      const json = await res.json() as { content?: { type: string; text?: string }[] };
      const text = json.content?.find(c => c.type === 'text')?.text ?? '';
      log.debug('response', { chars: text.length, attempt });
      return text;
    }
    if (res.status === 429 || res.status === 529) {
      lastErr = new Error(`Anthropic ${res.status}`);
      log.warn('retrying', { status: res.status, attempt });
      if (attempt < delays.length) await sleep(delays[attempt]!);
      continue;
    }
    const errText = await res.text();
    log.error('http error', res.status, errText.slice(0, 300));
    throw new Error(`Anthropic ${res.status}: ${errText.slice(0, 200)}`);
  }
  throw lastErr ?? new Error('Anthropic: exhausted retries');
}

export async function callClaudeJson<T>(args: CallArgs): Promise<T | null> {
  const text = await callClaude(args);
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(stripped) as T; } catch { return null; }
}

export async function validateKey(apiKey: string): Promise<ValidateResult> {
  try {
    await callClaude({ apiKey, prompt: 'ping', maxTokens: 1 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e) };
  }
}
```

- [ ] **Step 2: Typecheck** — Run: `npm run typecheck` → PASS.

- [ ] **Step 3: Commit**

```bash
git add src/background/anthropic-client.ts
git commit -m "feat(claude): API client with PDF input, JSON helper, key validation

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 5: Parse prompt

**Files:**
- Create: `src/shared/prompts.ts`

- [ ] **Step 1: Write `src/shared/prompts.ts`**

```ts
// Prompt that turns a resume (sent as a PDF document block) into a strict-JSON
// MasterProfile + DesignSpec. Rules: extract only what's present; never invent.

export function buildParsePrompt(): string {
  return `You are parsing a resume PDF (attached) into structured JSON.

Return ONLY a single JSON object — no prose, no code fences — with exactly these two keys:

{
  "masterProfile": {
    "contact": { "name": "", "email": "", "phone": "", "city": "", "state": "", "country": "" },
    "links": { "linkedin": "", "github": "", "website": "" },
    "summary": "",
    "experience": [ { "company": "", "title": "", "start": "", "end": "", "bullets": [""] } ],
    "education": [ { "school": "", "degree": "", "field": "", "start": "", "end": "" } ],
    "skills": [""],
    "projects": [ { "name": "", "description": "", "link": "" } ],
    "certifications": [""]
  },
  "designSpec": {
    "columns": 1,
    "sectionOrder": ["summary","experience","education","skills"],
    "fonts": { "heading": "Helvetica", "body": "Helvetica" },
    "sizes": { "name": 22, "heading": 13, "body": 10 },
    "accentColor": "#5b5bf6",
    "margins": "0.75in"
  }
}

Rules:
- Extract ONLY information present in the resume. Do NOT invent or guess facts.
- For any missing string use "" and for any missing list use [].
- "designSpec" is your best-effort reading of the resume's visual layout:
  number of columns, the order sections appear in, approximate font family,
  font sizes in points, the dominant accent color as a hex string, and page margins.
- Keep bullets verbatim where possible; do not summarize them away.`;
}
```

- [ ] **Step 2: Typecheck** — Run: `npm run typecheck` → PASS.

- [ ] **Step 3: Commit**

```bash
git add src/shared/prompts.ts
git commit -m "feat(prompts): resume-to-JSON parse prompt

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 6: Profile parser

**Files:**
- Create: `src/background/profile-parser.ts`

- [ ] **Step 1: Write `src/background/profile-parser.ts`**

```ts
import { callClaudeJson } from './anthropic-client';
import { buildParsePrompt } from '../shared/prompts';
import { emptyProfile, emptyDesignSpec } from '../shared/types';
import type { ParsedResume, MasterProfile, DesignSpec } from '../shared/types';
import { createLogger } from '../shared/logger';

const log = createLogger('parser');

/** Parse a base64 PDF into a ParsedResume. Throws on hard failure (network/auth);
 *  returns a shape-normalized result, filling any missing fields with empties. */
export async function parseResume(apiKey: string, pdfBase64: string): Promise<ParsedResume> {
  const raw = await callClaudeJson<Partial<ParsedResume>>({
    apiKey, prompt: buildParsePrompt(), pdfBase64, maxTokens: 4096,
  });
  if (!raw) throw new Error('Could not parse the resume — the model returned invalid JSON. Try again.');

  const masterProfile: MasterProfile = { ...emptyProfile(), ...(raw.masterProfile ?? {}) };
  masterProfile.contact = { ...emptyProfile().contact, ...(raw.masterProfile?.contact ?? {}) };
  masterProfile.links = { ...emptyProfile().links, ...(raw.masterProfile?.links ?? {}) };
  const designSpec: DesignSpec = { ...emptyDesignSpec(), ...(raw.designSpec ?? {}) };

  log.info('parsed', {
    name: masterProfile.contact.name,
    experience: masterProfile.experience.length,
    skills: masterProfile.skills.length,
  });
  return { masterProfile, designSpec };
}
```

- [ ] **Step 2: Typecheck** — Run: `npm run typecheck` → PASS.

- [ ] **Step 3: Commit**

```bash
git add src/background/profile-parser.ts
git commit -m "feat(parser): base64 PDF to normalized ParsedResume

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 7: Background message router

**Files:**
- Rewrite: `src/background/index.ts`

- [ ] **Step 1: Write `src/background/index.ts`**

```ts
import type { Message } from '../shared/types';
import * as storage from './storage';
import { validateKey } from './anthropic-client';
import { parseResume } from './profile-parser';
import { createLogger, initDebugFromStorage } from '../shared/logger';

const log = createLogger('bg');
void initDebugFromStorage();

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  log.debug('message', msg.type);
  handle(msg)
    .then(data => sendResponse({ ok: true, data }))
    .catch(e => { log.error('handler failed', msg.type, e); sendResponse({ ok: false, error: String(e?.message ?? e) }); });
  return true; // async response
});

async function handle(msg: Message): Promise<unknown> {
  switch (msg.type) {
    case 'getApiKey':      return storage.getApiKey();
    case 'setApiKey':      await storage.setApiKey(msg.apiKey); return null;
    case 'validateApiKey': return validateKey(msg.apiKey);
    case 'getProfile':     return storage.getProfile();
    case 'saveProfile':    await storage.saveProfile(msg.masterProfile, msg.designSpec); return null;
    case 'parseResume': {
      const apiKey = await storage.getApiKey();
      if (!apiKey) throw new Error('No API key set.');
      return parseResume(apiKey, msg.pdfBase64);
    }
    case 'getDebug':       return storage.getDebug();
    case 'setDebug':       await storage.setDebugMode(msg.on); return null;
  }
}

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
log.info('service worker booted');
```

- [ ] **Step 2: Typecheck + build** — Run: `npm run typecheck && npm run build` → PASS / builds.

- [ ] **Step 3: Commit**

```bash
git add src/background/index.ts
git commit -m "feat(bg): message router for keys, profile, parse, debug

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 8: Panel styles (light + dark)

**Files:**
- Rewrite: `src/panel/styles.css`

- [ ] **Step 1: Write `src/panel/styles.css`** (indigo accent; light/dark via `prefers-color-scheme`; classes match the views below and `docs/ui-mockup.html`)

```css
:root {
  color-scheme: light dark;
  --accent: #5b5bf6; --accent-ink: #fff; --accent-soft: #ececff;
  --ink: #0f172a; --muted: #64748b; --line: #e6e8ee; --soft: #f5f6f9; --soft2: #eef0f6;
  --panel: #fff; --ok: #0f9d6f; --ok-soft: #e6f6ef; --warn: #d97706; --warn-soft: #fff4e2;
  --radius: 16px; --radius-sm: 10px;
  --font: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --accent: #7d7dff; --accent-soft: #23234a;
    --ink: #e7eaf3; --muted: #9aa3b8; --line: #262b3a; --soft: #161a27; --soft2: #1d2231;
    --panel: #0f1320; --ok-soft: #11271f; --warn-soft: #2a2113;
  }
  body { background: #0b0d12; }
}
* { box-sizing: border-box; }
body { margin: 0; font-family: var(--font); color: var(--ink); background: var(--panel); }
#app { max-width: 440px; margin: 0 auto; }
.top { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 1px solid var(--line); }
.logo { width: 28px; height: 28px; border-radius: 8px; background: linear-gradient(135deg, #5b5bf6, #8a7bff); display: grid; place-items: center; color: #fff; font-weight: 800; }
.brand { font-weight: 700; font-size: 15px; }
.top .right { margin-left: auto; }
.body { padding: 18px 16px 22px; }
.steps { display: flex; gap: 6px; margin-bottom: 16px; }
.dot { height: 5px; border-radius: 99px; background: var(--soft2); flex: 1; }
.dot.on { background: var(--accent); }
h2 { font-size: 18px; margin: 0 0 4px; }
.hint { color: var(--muted); font-size: 13px; line-height: 1.5; margin: 0 0 16px; }
label.field { display: block; margin-bottom: 14px; font-size: 12.5px; font-weight: 600; color: var(--muted); }
.req { color: var(--accent); }
input, textarea, select { width: 100%; margin-top: 6px; border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 11px 12px; font-size: 13.5px; font-family: var(--font); color: var(--ink); background: var(--panel); outline: none; }
input:focus, textarea:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }
textarea { resize: vertical; line-height: 1.5; }
.btn { width: 100%; border: none; border-radius: var(--radius-sm); padding: 12px 14px; font-size: 14px; font-weight: 700; cursor: pointer; font-family: var(--font); }
.btn.primary { background: var(--accent); color: var(--accent-ink); }
.btn.ghost { background: var(--soft); color: var(--muted); }
.btn[disabled] { opacity: .5; cursor: default; }
.row { display: flex; gap: 10px; margin-top: 16px; }
.row .btn { flex: 1; }
.drop { border: 1.5px dashed var(--line); border-radius: var(--radius); padding: 22px; text-align: center; color: var(--muted); background: var(--soft); cursor: pointer; }
.drop:hover { border-color: var(--accent); }
.file-chip { display: flex; gap: 10px; background: var(--ok-soft); border: 1px solid #bfe7d4; border-radius: var(--radius-sm); padding: 10px 12px; font-size: 13px; margin-top: 10px; }
.card { border: 1px solid var(--line); border-radius: var(--radius); padding: 14px; margin-bottom: 12px; }
.card h3 { margin: 0 0 10px; font-size: 13px; text-transform: uppercase; letter-spacing: .6px; color: var(--muted); }
.banner { display: flex; gap: 10px; align-items: flex-start; background: var(--accent-soft); border: 1px solid var(--line); border-radius: var(--radius-sm); padding: 11px 12px; font-size: 12.5px; margin-bottom: 14px; }
.error { color: #c0392b; font-size: 12.5px; margin: 8px 0 0; }
.spinner { text-align: center; color: var(--muted); font-size: 13px; padding: 30px 0; }
.toggle { display: flex; align-items: center; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid var(--line); }
.toggle:last-child { border-bottom: none; }
.sw { width: 42px; height: 24px; border-radius: 99px; background: var(--soft2); position: relative; cursor: pointer; flex: none; }
.sw::after { content: ""; position: absolute; top: 2px; left: 2px; width: 20px; height: 20px; border-radius: 50%; background: #fff; transition: .15s; }
.sw.on { background: var(--accent); }
.sw.on::after { left: 20px; }
nav { display: flex; gap: 6px; padding: 8px 16px; border-bottom: 1px solid var(--line); }
nav button { background: none; border: none; color: var(--muted); font-weight: 600; font-size: 13px; cursor: pointer; padding: 6px 8px; border-radius: 8px; }
nav button.active { color: var(--accent); background: var(--accent-soft); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { background: var(--soft2); border-radius: 99px; padding: 4px 10px; font-size: 12px; }
```

- [ ] **Step 2: Build** — Run: `npm run build` → copies styles.css to dist.

- [ ] **Step 3: Commit**

```bash
git add src/panel/styles.css
git commit -m "feat(panel): modern styles with light/dark themes

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 9: Panel shell — app.ts (boot, routing, messaging)

**Files:**
- Rewrite: `src/panel/app.ts`

- [ ] **Step 1: Write `src/panel/app.ts`**

```ts
import type { Message, StoredProfile } from '../shared/types';
import { createLogger, initDebugFromStorage } from '../shared/logger';
import { renderApiKey } from './views/setup-api-key';
import { renderResume } from './views/setup-resume';
import { renderReview } from './views/setup-review';
import { renderMain } from './views/main';
import { renderSettings } from './views/settings';
import type { ParsedResume } from '../shared/types';

const log = createLogger('panel');

export type View = 'api-key' | 'resume' | 'review' | 'main' | 'settings';

// In-memory setup carry-over (parsed result flows from resume → review).
export const setupCtx: { parsed: ParsedResume | null } = { parsed: null };

export async function send<T = unknown>(msg: Message): Promise<T> {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) { log.error('send failed', msg.type, res?.error); throw new Error(res?.error ?? 'message failed'); }
  return res.data as T;
}

let current: View = 'api-key';
export function navigate(view: View): void { current = view; render(); }

function render(): void {
  const root = document.getElementById('app')!;
  root.innerHTML = '';
  const showNav = current === 'main' || current === 'settings';
  if (showNav) root.appendChild(navBar());
  const view = document.createElement('div');
  root.appendChild(view);
  switch (current) {
    case 'api-key':  renderApiKey(view); break;
    case 'resume':   renderResume(view); break;
    case 'review':   renderReview(view); break;
    case 'main':     renderMain(view); break;
    case 'settings': void renderSettings(view); break;
  }
}

function navBar(): HTMLElement {
  const nav = document.createElement('nav');
  for (const [v, label] of [['main', 'Home'], ['settings', 'Settings']] as const) {
    const b = document.createElement('button');
    b.textContent = label;
    if (current === v) b.classList.add('active');
    b.onclick = () => navigate(v);
    nav.appendChild(b);
  }
  return nav;
}

async function boot(): Promise<void> {
  await initDebugFromStorage();
  const [apiKey, profile] = await Promise.all([
    send<string | null>({ type: 'getApiKey' }),
    send<StoredProfile>({ type: 'getProfile' }),
  ]);
  if (!apiKey) current = 'api-key';
  else if (!profile) current = 'resume';
  else current = 'main';
  render();
}

void boot();
```

- [ ] **Step 2: Note** — Views referenced here are created in Tasks 10–13. Typecheck will fail until then; that's expected. Proceed to Task 10.

---

## Task 10: Screen 1 — API key

**Files:**
- Create: `src/panel/views/setup-api-key.ts`

- [ ] **Step 1: Write `src/panel/views/setup-api-key.ts`**

```ts
import { send, navigate } from '../app';
import type { ValidateResult } from '../../shared/types';

export function renderApiKey(root: HTMLElement): void {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <div class="steps"><div class="dot on"></div><div class="dot"></div><div class="dot"></div></div>
      <h2>Connect your AI key</h2>
      <p class="hint">Job Pilot uses Claude to tailor your resume, write cover letters, and answer questions. Your key is stored locally — nothing leaves your machine except calls to Anthropic.</p>
      <label class="field">Anthropic API key <span class="req">*</span>
        <input id="apiKey" type="password" placeholder="sk-ant-…" autocomplete="off" />
      </label>
      <div class="banner">🔒 Stored only in your browser. Change or remove it anytime in Settings.</div>
      <p id="err" class="error" hidden></p>
      <button id="go" class="btn primary">Validate &amp; continue</button>
    </div>`;
  const input = root.querySelector<HTMLInputElement>('#apiKey')!;
  const btn = root.querySelector<HTMLButtonElement>('#go')!;
  const err = root.querySelector<HTMLParagraphElement>('#err')!;

  btn.onclick = async () => {
    const key = input.value.trim();
    err.hidden = true;
    if (!key.startsWith('sk-ant-')) { err.textContent = 'That does not look like an Anthropic key (starts with sk-ant-).'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Validating…';
    try {
      const res = await send<ValidateResult>({ type: 'validateApiKey', apiKey: key });
      if (!res.ok) { err.textContent = `Key rejected: ${res.error}`; err.hidden = false; return; }
      await send({ type: 'setApiKey', apiKey: key });
      navigate('resume');
    } catch (e) {
      err.textContent = String((e as Error).message); err.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Validate & continue';
    }
  };
}
```

- [ ] **Step 2: Commit** (after Task 13 typechecks clean)

---

## Task 11: Screen 2 — resume + links

**Files:**
- Create: `src/panel/views/setup-resume.ts`

- [ ] **Step 1: Write `src/panel/views/setup-resume.ts`**

```ts
import { send, navigate, setupCtx } from '../app';
import type { ParsedResume } from '../../shared/types';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function renderResume(root: HTMLElement): void {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <div class="steps"><div class="dot on"></div><div class="dot on"></div><div class="dot"></div></div>
      <h2>Add your resume</h2>
      <p class="hint">Upload your most up-to-date resume PDF once. Claude reads it into a structured profile you'll review next.</p>
      <label class="drop" id="drop">📄 <b>Click to choose your resume PDF</b>
        <input id="file" type="file" accept="application/pdf,.pdf" hidden />
      </label>
      <div id="chip" class="file-chip" hidden></div>
      <label class="field" style="margin-top:16px">LinkedIn URL
        <input id="linkedin" type="url" placeholder="https://linkedin.com/in/…" />
      </label>
      <label class="field">GitHub URL
        <input id="github" type="url" placeholder="https://github.com/…" />
      </label>
      <p id="err" class="error" hidden></p>
      <div class="row">
        <button id="back" class="btn ghost">Back</button>
        <button id="go" class="btn primary" disabled>Parse with AI →</button>
      </div>
      <div id="loading" class="spinner" hidden>Parsing your resume with Claude…</div>
    </div>`;

  const fileInput = root.querySelector<HTMLInputElement>('#file')!;
  const drop = root.querySelector<HTMLLabelElement>('#drop')!;
  const chip = root.querySelector<HTMLDivElement>('#chip')!;
  const go = root.querySelector<HTMLButtonElement>('#go')!;
  const err = root.querySelector<HTMLParagraphElement>('#err')!;
  const loading = root.querySelector<HTMLDivElement>('#loading')!;
  let pdfBase64 = '';

  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    chip.hidden = false; chip.textContent = `✓ ${file.name} (${Math.round(file.size / 1024)} KB)`;
    pdfBase64 = await fileToBase64(file);
    go.disabled = false;
  };

  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => navigate('api-key');

  go.onclick = async () => {
    err.hidden = true;
    if (!pdfBase64) return;
    go.disabled = true; loading.hidden = false;
    try {
      const parsed = await send<ParsedResume>({ type: 'parseResume', pdfBase64 });
      // Seed links the user typed (override only if non-empty).
      const linkedin = root.querySelector<HTMLInputElement>('#linkedin')!.value.trim();
      const github = root.querySelector<HTMLInputElement>('#github')!.value.trim();
      if (linkedin) parsed.masterProfile.links.linkedin = linkedin;
      if (github) parsed.masterProfile.links.github = github;
      setupCtx.parsed = parsed;
      navigate('review');
    } catch (e) {
      err.textContent = `${String((e as Error).message)} — you can retry, or continue and fill it in manually.`;
      err.hidden = false;
      // Offer manual path:
      const manual = document.createElement('button');
      manual.className = 'btn ghost'; manual.textContent = 'Fill in manually';
      manual.onclick = () => { setupCtx.parsed = null; navigate('review'); };
      err.after(manual);
    } finally {
      go.disabled = false; loading.hidden = true;
    }
  };
}
```

- [ ] **Step 2: Commit** (after Task 13 typechecks clean)

---

## Task 12: Screen 3 — profile form + review

**Files:**
- Create: `src/panel/views/profile-form.ts`, `src/panel/views/setup-review.ts`

- [ ] **Step 1: Write `src/panel/views/profile-form.ts`** (editable fields + reader)

```ts
import type { MasterProfile } from '../../shared/types';
import { emptyProfile } from '../../shared/types';

export function renderProfileForm(root: HTMLElement, p: MasterProfile): void {
  const v = (s: string) => s.replace(/"/g, '&quot;');
  root.innerHTML = `
    <form id="profileForm">
      <div class="card"><h3>Contact</h3>
        <label class="field">Full name<input id="name" value="${v(p.contact.name)}" /></label>
        <label class="field">Email<input id="email" value="${v(p.contact.email)}" /></label>
        <label class="field">Phone<input id="phone" value="${v(p.contact.phone)}" /></label>
        <label class="field">City<input id="city" value="${v(p.contact.city)}" /></label>
        <label class="field">State<input id="state" value="${v(p.contact.state)}" /></label>
        <label class="field">Country<input id="country" value="${v(p.contact.country)}" /></label>
      </div>
      <div class="card"><h3>Links</h3>
        <label class="field">LinkedIn<input id="linkedin" value="${v(p.links.linkedin)}" /></label>
        <label class="field">GitHub<input id="github" value="${v(p.links.github)}" /></label>
        <label class="field">Website<input id="website" value="${v(p.links.website)}" /></label>
      </div>
      <div class="card"><h3>Summary</h3>
        <textarea id="summary" rows="4">${p.summary}</textarea>
      </div>
      <div class="card"><h3>Skills (comma-separated)</h3>
        <input id="skills" value="${v(p.skills.join(', '))}" />
      </div>
      <div class="card"><h3>Experience</h3>
        <p class="hint">${p.experience.length} role(s) parsed. Edit in detail later; contact + summary are what applications use most.</p>
        <div class="chips">${p.experience.map(e => `<span class="chip">${e.title || '—'} · ${e.company || '—'}</span>`).join('')}</div>
      </div>
    </form>`;
}

export function readProfileForm(root: HTMLElement, base: MasterProfile): MasterProfile {
  const val = (id: string) => (root.querySelector('#' + id) as HTMLInputElement | HTMLTextAreaElement)?.value.trim() ?? '';
  const p: MasterProfile = { ...emptyProfile(), ...base };
  p.contact = { name: val('name'), email: val('email'), phone: val('phone'), city: val('city'), state: val('state'), country: val('country') };
  p.links = { linkedin: val('linkedin'), github: val('github'), website: val('website') };
  p.summary = val('summary');
  p.skills = val('skills').split(',').map(s => s.trim()).filter(Boolean);
  return p; // experience/education/projects/certifications carried from base (parsed)
}
```

- [ ] **Step 2: Write `src/panel/views/setup-review.ts`**

```ts
import { send, navigate, setupCtx } from '../app';
import { renderProfileForm, readProfileForm } from './profile-form';
import { emptyProfile, emptyDesignSpec } from '../../shared/types';
import type { MasterProfile, DesignSpec } from '../../shared/types';

export function renderReview(root: HTMLElement): void {
  const base: MasterProfile = setupCtx.parsed?.masterProfile ?? emptyProfile();
  const designSpec: DesignSpec = setupCtx.parsed?.designSpec ?? emptyDesignSpec();

  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <div class="steps"><div class="dot on"></div><div class="dot on"></div><div class="dot on"></div></div>
      <h2>Review your profile</h2>
      <p class="hint">Claude extracted this from your resume. Edit anything that's off — this becomes the source of truth for every application.</p>
      <div id="form"></div>
      <p id="err" class="error" hidden></p>
      <div class="row">
        <button id="back" class="btn ghost">Back</button>
        <button id="save" class="btn primary">Save &amp; finish</button>
      </div>
    </div>`;

  renderProfileForm(root.querySelector<HTMLDivElement>('#form')!, base);
  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => navigate('resume');

  root.querySelector<HTMLButtonElement>('#save')!.onclick = async () => {
    const err = root.querySelector<HTMLParagraphElement>('#err')!;
    const profile = readProfileForm(root, base);
    if (!profile.contact.name || !profile.contact.email) {
      err.textContent = 'Name and email are required.'; err.hidden = false; return;
    }
    await send({ type: 'saveProfile', masterProfile: profile, designSpec });
    setupCtx.parsed = null;
    navigate('main');
  };
}
```

- [ ] **Step 3: Commit** (after Task 13 typechecks clean)

---

## Task 13: Main placeholder + Settings (debug toggle)

**Files:**
- Create: `src/panel/views/main.ts`, `src/panel/views/settings.ts`

- [ ] **Step 1: Write `src/panel/views/main.ts`**

```ts
import { send } from '../app';
import type { StoredProfile } from '../../shared/types';

export async function renderMain(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <h2>You're set up</h2>
      <p class="hint" id="who">Loading…</p>
      <div class="banner">🚧 Per-job tailoring &amp; form-filling arrive in the next sub-projects. Your profile is saved and ready.</div>
    </div>`;
  const profile = await send<StoredProfile>({ type: 'getProfile' });
  root.querySelector('#who')!.textContent = profile
    ? `Master profile saved for ${profile.masterProfile.contact.name || 'you'}.`
    : 'No profile found.';
}
```

- [ ] **Step 2: Write `src/panel/views/settings.ts`**

```ts
import { send } from '../app';
import type { StoredProfile } from '../../shared/types';

export async function renderSettings(root: HTMLElement): Promise<void> {
  const [apiKey, profile, debug] = await Promise.all([
    send<string | null>({ type: 'getApiKey' }),
    send<StoredProfile>({ type: 'getProfile' }),
    send<boolean>({ type: 'getDebug' }),
  ]);
  const masked = apiKey ? `sk-ant-••••${apiKey.slice(-4)}` : 'not set';
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <h2>Settings</h2>
      <div class="card"><h3>Account</h3>
        <div class="toggle"><div><div>Anthropic API key</div><div class="hint">${masked}</div></div></div>
        <div class="toggle"><div><div>Master profile</div><div class="hint">${profile?.masterProfile.contact.name ?? 'none'}</div></div></div>
      </div>
      <div class="card"><h3>Developer</h3>
        <div class="toggle"><div><div>Debug mode</div><div class="hint">Print every log to the Chrome console</div></div>
          <div id="sw" class="sw ${debug ? 'on' : ''}"></div></div>
      </div>
    </div>`;
  const sw = root.querySelector<HTMLDivElement>('#sw')!;
  sw.onclick = async () => {
    const on = !sw.classList.contains('on');
    sw.classList.toggle('on', on);
    await send({ type: 'setDebug', on });
  };
}
```

- [ ] **Step 3: Typecheck + build**

Run: `npm run typecheck && npm run build`
Expected: PASS / builds with all views resolved.

- [ ] **Step 4: Commit the panel UI**

```bash
git add src/panel/
git commit -m "feat(panel): setup wizard, review, main, settings views

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Task 14: End-to-end manual verification

**Files:** none (verification only)

- [ ] **Step 1: Rebuild and reload**

Run: `npm run build`
Then `chrome://extensions` → reload Job Pilot → open the side panel.

- [ ] **Step 2: Walk the flow against acceptance criteria**

1. Fresh profile (clear storage if needed via DevTools → Application → Storage) → Screen 1 shows.
2. Enter a bad key → rejected with message. Enter a real `sk-ant-…` key → advances to Screen 2.
3. Upload `sample-resume/AkanshaJainResume.pdf`, click "Parse with AI" → spinner → Screen 3 populated with name/email/contact/summary/skills.
4. Edit a field, click "Save & finish" → lands on Main showing the saved name.
5. Reload the panel → goes straight to Main (setup skipped).
6. Settings → toggle Debug mode on → open the service-worker console (chrome://extensions → "service worker") and the side-panel DevTools → confirm `[JobPilot]` logs appear; toggle off → logs go quiet.

- [ ] **Step 3: Note any gaps**, fix, rebuild, re-verify.

- [ ] **Step 4: Final commit if fixes were made**

```bash
git add -A
git commit -m "fix: setup flow polish after manual verification

Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>"
```

---

## Done criteria

All acceptance criteria in `docs/2026-05-26-subproject-1-setup-master-profile-spec.md` §8 pass. The extension installs, runs setup end-to-end with the sample resume, persists the profile, and debug mode prints to the Chrome console. Ready for Sub-project 2 (resume/cover-letter PDF pipeline).

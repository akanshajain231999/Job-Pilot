# Sub-project 4 — Per-Job Orchestration UI (Spec)

- **Date:** 2026-05-27
- **Status:** Spec (pre-plan)
- **Parent design:** `docs/2026-05-25-ai-job-application-architecture.md`
- **Provisional plan:** `docs/2026-05-26-subproject-4-per-job-ui-plan.md` (decisions below supersede its open questions)
- **Visual reference:** `docs/ui-mockup.html` (APPLY: DETECT / REVIEW / FILL REPORT screens)
- **Depends on:** SP1 (master profile, Claude client, storage, logger), SP2 (tailor, cover, render, artifacts, JD fetch), SP3 (detectForm, fillPage, fill report) — all merged to `main`.
- **Build approach:** functionality first, **tests deferred** (no TDD); vitest+jsdom for pure/DOM-readable modules where it helps.

---

## 1. Goal

Tie SP1–SP3 into the end-to-end **per-job** experience: from a side panel opened on an application page, the user lands on a **Detect** screen, clicks **Prepare application** to get tailored documents + draft form answers, edits anything on a **Review** screen, clicks **Fill the page**, and lands on a **Report** of what filled / needs review / needs manual attach — with no auto-submit. The existing "Tailor for a job" paste-JD entry point continues to work alongside this flow.

---

## 2. Locked decisions

| # | Decision | Choice |
|---|----------|--------|
| 1 | Detection trigger | **Hybrid**: auto-detect on tab change/panel-open for **known ATS hosts** (Greenhouse, Lever to start; grow the list); for unknown hosts a **"Check this page" button** prompts the SP3 per-site permission. Avoids broad `<all_urls>`. |
| 2 | Relationship with `documents` view | **Keep both** as separate entry points from Home: existing **"Tailor for a job"** (manual paste-JD) AND new **"Apply on this page"** (this flow). |
| 3 | Re-visit behaviour | **Reuse the saved JobArtifact** for a known jobUrl — jump straight to Review. "Regenerate" re-runs Claude **preserving any field the user has edited** (per-field dirty tracking). |
| 4 | State plumbing (bg→panel) | **`chrome.runtime.sendMessage` push** from background on tab events; panel listens via `onMessage`. No long-lived port (lets the MV3 service worker sleep). |
| 5 | PDF render timing | PDFs render on **"Fill the page →"** (not on Prepare). Review screen previews the resume in HTML (the SP2 `buildResumeHtml` the PDF mirrors). |
| 6 | Submit stance | **Never auto-submitted** (inherited from SP3, restated here as an invariant). |

---

## 3. Architecture & flow

Background is the brain (matches SP2/SP3). Panel is a thin reactive shell.

```
[Tab activated/updated]
  ats-state.ts:
    host ∈ KNOWN_ATS_HOSTS → run SP3 detectForm in that tab → broadcast TabState
    else                    → broadcast TabState{ kind:'unsupported' }

[Panel opens / navigates to apply flow]
  apply-controller subscribes to ApplyEvent broadcasts AND asks bg for the current TabState.
  Routes the apply view to detect | review | report based on (state + saved artifact).

[Detect screen → Prepare application]
  apply-orchestrator.prepareApplication(tabId, jobUrl):
    parallel:
      fetchJdFromActiveTab()                (SP2 — ATS API or active-tab scrape)
      tailorResume(profile, jdText)          (SP2)
      writeCoverLetter(profile, jdText)      (SP2)
      executeScript(readForm)                (SP3)
    sequential after readForm:
      mapFields(schema, profile, draftArtifact, apiKey)   (SP3)
    save draft PreparedJob (no PDFs yet) → route to Review screen.

[Review screen → Fill the page →]
  renderResumePdf + renderCoverPdf      (SP2 offscreen)
  artifacts.saveArtifact (now with PDFs)
  fillApplicationPage(tabId, origin, profile, preparedJob, apiKey)   (SP3 → FillReport)
  route to Report screen.

[Report screen]
  show FillReport (filled / needsReview / sensitive / unfillable / attachments).
  Re-open review button. No submit click anywhere.
```

---

## 4. Components / file structure

```
src/background/
  ats-state.ts          tab listeners → detect on known ATS hosts → broadcast TabState; cache by tabId
  apply-orchestrator.ts prepareApplication(tabId, jobUrl) — composes JD + tailor + cover + read+map
  index.ts              + handlers: 'getTabState', 'prepareApplication', 'fillNow'
src/shared/
  apply-types.ts        TabState, PreparedJob, ApplyEvent
  ats-hosts.ts          KNOWN_ATS_HOSTS list + isKnownAts(url) + atsHostKind(url)
src/panel/
  apply-controller.ts   subscribes to ApplyEvent broadcasts; owns the apply view router
  views/
    apply-detect.ts     mockup APPLY:DETECT  — banner + job summary + Prepare button
    apply-review.ts     mockup APPLY:REVIEW  — doc preview + cover textarea + answers w/ pills + Fill button
    apply-report.ts     mockup APPLY:FILL REPORT — result rows + reassurance + re-open review
  views/main.ts         + second button "Apply on this page" beside existing "Tailor for a job"
  app.ts                + apply views in the View union + router
```

Boundaries: `ats-state` is the only place that wires `chrome.tabs` listeners; `apply-orchestrator` is the only place that composes SP2+SP3 calls; views are thin renderers driven by the controller's state.

---

## 5. Data model

```ts
// shared/apply-types.ts
type TabState =
  | { kind: 'unknown';      tabId: number; url?: string }
  | { kind: 'unsupported';  tabId: number; url: string; host: string }   // not a known ATS
  | { kind: 'checking';     tabId: number }
  | { kind: 'known-ats';    tabId: number; url: string; host: string; hasForm: boolean; jobTitle?: string };

// Saved per-job. Extends SP2 JobArtifact with the SP3 mapping context.
type PreparedJob = JobArtifact & {
  valueMap: ValueMap;          // SP3 mapper output
  formSchema: FormSchema;      // SP3 reader output (for re-fill / report)
  preparedAt: string;          // ISO
  edits: Record<string /* path */, true>;  // dirty bits for fields/sections the user has edited
};

type ApplyEvent =
  | { kind: 'tab-state'; state: TabState }
  | { kind: 'prepare-progress'; step: 'jd' | 'tailor' | 'cover' | 'read-form' | 'map' }
  | { kind: 'fill-progress';    step: 'render-pdfs' | 'fill' | 'attach' };
```

Storage shape evolves cleanly: SP2's `artifacts` list already keys by `jobUrl`. SP4 stores the extended `PreparedJob` in the same slot. Old artifacts without the SP4 fields are tolerated as a partial: missing `valueMap`/`formSchema` means "this was pre-SP4" → re-prepare on open.

`edits` dirty bits power Regenerate-preserving-edits: regenerate fetches new Claude output but only writes fields where `edits[path]` is unset.

---

## 6. Detection trigger + permission flow

`ats-hosts.ts` exports a constant list of host-matchers (substring or regex per host). Initial set:

```ts
export const KNOWN_ATS_HOSTS = [
  { kind: 'greenhouse', match: /(^|\.)greenhouse\.io$/ },          // boards.greenhouse.io, job-boards.greenhouse.io
  { kind: 'lever',      match: /(^|\.)lever\.co$/ },               // jobs.lever.co
];
```

`ats-state.ts` flow on tab events (`tabs.onActivated`, `tabs.onUpdated` with `status === 'complete'`):

1. Identify tab URL.
2. If host doesn't match any KNOWN_ATS_HOSTS → broadcast `unsupported`.
3. If it matches but we don't yet hold the per-site host permission → broadcast `unsupported` (the user clicks "Check this page" in the panel, which calls `chrome.permissions.request` and re-triggers detect).
4. If permission held → broadcast `checking`, run SP3 `detectForm` via `executeScript`, then broadcast `known-ats` with `hasForm`.

The known-ATS list grows by code change; that's fine for v1 (the list is small and review-time gated). No `<all_urls>`.

---

## 7. Caching + regeneration UX

- `getArtifact(jobUrl)` returns the `PreparedJob` or null. The apply-controller uses it on entering the apply view:
  - **None** → show **Detect** with Prepare button.
  - **Exists** → show **Review** seeded with the cached content; no Claude calls.
- **Edit tracking:** every editable field on Review writes its path into `edits` on first user change. The path is the field's selector (form answers) or a known string for resume sections (e.g. `resume.summary`, `resume.experience[0].bullets`, `cover.body`).
- **Regenerate** on Review:
  - Resume + cover: re-run `tailorResume` / `writeCoverLetter`. For each tracked dirty path, keep the user value; for the rest, accept the new value.
  - Form answers: re-run `mapFields`; same dirty-bit merge.
  - After regenerate, `edits` is unchanged (the user's edits remain dirty against the new baseline).
- **PDFs are NOT cached as stale** — they re-render at Fill time from whatever the user just confirmed on Review.

---

## 8. No-submit invariant + error handling

- The apply flow only ever issues `detectForm`, `readForm`, `fillFields`, `attachFile` via SP3 — none of which click submit/apply. SP3's invariant carries over.
- Permission denied (Prepare or Fill) → toast/message, abort, no state mutation.
- Per-step Prepare failures are non-fatal: the orchestrator emits step progress and returns a `PreparedJob` with whatever succeeded. Review shows the missing parts with a per-section **Retry** (e.g., "Cover letter failed — Retry"). Partial preparation is explicit, never silent.
- `fillNow` errors (no form, permission denied) route back to Detect with the reason banner.
- The Report screen shows whatever the `FillReport` says — including SP3's manual-attach fallback for cover PDF when no cover input exists.

---

## 9. Testing

- **Unit (vitest):**
  - `ats-hosts.isKnownAts` and host classification (Greenhouse URL variants, Lever, unknowns).
  - A small reducer for `apply-controller` that maps `(TabState, savedArtifact) → ApplyView`.
  - `apply-orchestrator.prepareApplication` step composition with stubbed SP2/SP3 deps.
  - Dirty-bit merge: regenerate keeps edits, accepts non-edited new values.
- **Manual E2E:** live Greenhouse + Lever postings — open panel → auto-Detect → Prepare → Review (edit a field) → Regenerate (edit preserved) → Fill → Report. Subsumes SP3 Task 9's live walkthrough.

---

## 10. Out of scope

- A "Recent jobs" list view (artifacts already exist; surfaced in v2).
- ATSs beyond Greenhouse + Lever (extend `KNOWN_ATS_HOSTS` later).
- Auto-submission (permanently — architectural invariant).
- Multi-tab parallel preparation (panel reflects the currently active tab only).
- Sharing or exporting `PreparedJob` outside chrome.storage.

---

## 11. Acceptance criteria

1. Opening the panel on a live **Greenhouse** or **Lever** apply page auto-shows the **Detect** screen with the job title.
2. **Prepare application** completes in one click and produces a `PreparedJob` (tailored resume text + cover text + form answers); the user is routed to the **Review** screen with all three editable. The HTML resume preview matches what the PDF will render (SP2 invariant).
3. Re-visiting the same `jobUrl` lands on **Review** with no Claude calls.
4. **Regenerate** re-runs Claude and preserves every field the user has edited; non-edited fields update to the new output.
5. **Fill the page →** renders the resume + cover PDFs, fills the page, attaches PDFs (or reports manual per SP3 §7), routes to **Report**.
6. **Report** lists filled / needsReview / sensitive / unfillable / attachments with the SP3 buckets; submit/apply is never clicked anywhere in the flow.
7. On an unknown host, a "Check this page" affordance triggers the SP3 per-site permission and re-runs detect.
8. The pre-existing **"Tailor for a job"** entry point still opens the `documents` view and works as before.
9. Everything runs client-side; debug logs flow to the Chrome console when debug mode is on.

---

## 12. Open questions / spike outcomes to record

- **Edit-path schema:** the exact set of dirty-bit paths for resume sections (e.g., `resume.experience[i].bullets[j]` vs. coarser `resume.experience[i].bullets`). Settle in the plan after a quick code spike with the existing `document-review` editor's onInput model.
- **Multi-tab race:** how `ats-state` handles fast tab switches while a previous detect is still in-flight (drop stale results by tabId + version counter).
- **Service worker wakeups:** confirm `chrome.runtime.sendMessage` broadcasts from a re-awakened SW reach a panel that's been open for hours (panel listener attaches at boot; SW push is fire-and-forget).
- **`hasForm: false` UX:** detected as a known ATS but no application form on this URL (e.g., the job-description page, not the apply page) — show a "Open application" hint linking to the apply URL if the JD page exposes one.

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
import type { FillReport, StoredProfile, MasterProfile, DesignSpec, ValueEntry } from '../shared/types';

const log = createLogger('apply-ctl');

type SubView = 'detect' | 'review' | 'report' | 'loading';

type State = {
  sub: SubView;
  tab: TabState | null;
  prepared: PreparedJob | null;
  report: FillReport | null;
  progress: string | null;       // human label like "tailoring resume…"
  error: string | null;
  masterProfile: MasterProfile | null;
  designSpec: DesignSpec | null;
};

// Each step has a small playlist of messages that rotate every PROGRESS_TICK_MS,
// so the user sees concrete activity instead of a single static line.
const PROGRESS_LABELS: Record<string, string[]> = {
  jd: [
    'Reading the job description with Claude…',
    'Picking out the must-haves the team wants…',
    'Mapping the role to your background…',
  ],
  tailor: [
    'Tailoring your resume to this role with Claude…',
    'Re-emphasizing the work that fits this JD…',
    'Choosing keywords a recruiter will scan for…',
    'Tightening bullets so every line earns its space…',
  ],
  cover: [
    'Drafting your cover letter with Claude…',
    'Connecting your real experience to what they need…',
    'Aiming for confident, not effusive…',
  ],
  'read-form': [
    'Reading the application form…',
    'Cataloging every field, dropdown, and file input…',
    'Tagging custom questions vs profile fields…',
  ],
  map: [
    'Drafting form answers with Claude…',
    'Matching your profile to each question…',
    'Calibrating confidence so tricky ones get flagged…',
  ],
  'render-pdfs': [
    'Typesetting your resume PDF…',
    'Embedding fonts and laying out the page…',
    'Rendering your cover letter to PDF…',
  ],
  fill: [
    'Filling the application page…',
    'Attaching your resume and cover letter…',
    'Final pass — nothing gets submitted automatically…',
  ],
};
const PROGRESS_TICK_MS = 1700;

let state: State = { sub: 'loading', tab: null, prepared: null, report: null, progress: null, error: null, masterProfile: null, designSpec: null };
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
      renderReview(root, state.prepared!, state.masterProfile!, state.designSpec!, {
        onFill: handleFill,
        onRegenerate: handleRegenerate,
        onBack: () => navigate('main'),
        onChange: (patch: Partial<PreparedJob>) => { state.prepared = { ...state.prepared!, ...patch } as PreparedJob; },
        onEdit: (path: string) => { state.prepared = { ...state.prepared!, edits: { ...state.prepared!.edits, [path]: true } } as PreparedJob; },
        onRegenerateField: handleRegenerateField,
        onClearEverything: handleClearEverything,
      });
      return;
    case 'report':
      renderReport(root, state.report!, { onReopen: handleReopenReview });
      return;
  }
}

let progressTimer: ReturnType<typeof setInterval> | null = null;
function clearProgressTimer(): void {
  if (progressTimer !== null) { clearInterval(progressTimer); progressTimer = null; }
}
function setError(msg: string): void { clearProgressTimer(); state.error = msg; state.progress = null; paint(); }
function setProgress(msg: string | null): void { clearProgressTimer(); state.progress = msg; state.error = null; paint(); }
function setProgressStep(step: string, message?: string): void {
  clearProgressTimer();
  state.error = null;
  // Real-event mode: the orchestrator sent a specific message about what just
  // happened (Claude call queued, response received, schema read, etc.). Show
  // it verbatim — no cycling, no fake activity.
  if (message) {
    state.progress = message;
    paint();
    return;
  }
  // Fallback to the static playlist for steps that haven't been migrated to
  // event-driven messages (e.g., a step kicks off without a pre-call message).
  const playlist = PROGRESS_LABELS[step] ?? ['Working…'];
  let idx = 0;
  state.progress = playlist[0]!;
  paint();
  if (playlist.length > 1) {
    progressTimer = setInterval(() => {
      idx = (idx + 1) % playlist.length;
      state.progress = playlist[idx]!;
      paint();
    }, PROGRESS_TICK_MS);
  }
}

async function handlePrepare(): Promise<void> {
  log.debug('handlePrepare click', { tabKind: state.tab?.kind });
  if (state.tab?.kind !== 'known-ats') {
    setError(`Can't prepare — the current tab is "${state.tab?.kind ?? 'unknown'}". Switch to a Greenhouse / Lever apply page in Chrome, then try again.`);
    return;
  }
  setProgress('Preparing application…');
  try {
    const prepared = await send<PreparedJob>({ type: 'prepareApplication', tabId: state.tab.tabId, url: state.tab.url });
    state.prepared = prepared; state.sub = 'review'; setProgress(null);
  } catch (e) { setError(String((e as Error).message)); }
}

async function handleRegenerate(): Promise<void> {
  log.debug('handleRegenerate click', { hasPrepared: !!state.prepared });
  if (!state.prepared) { setError('Nothing to regenerate — prepare an application first.'); return; }
  setProgress('Regenerating…');
  try {
    const next = await send<PreparedJob>({ type: 'regeneratePreparation', prior: state.prepared });
    state.prepared = next; setProgress(null);
  } catch (e) { setError(String((e as Error).message)); }
}

async function handleFill(): Promise<void> {
  log.debug('handleFill click', {
    tabKind: state.tab?.kind,
    hasPrepared: !!state.prepared,
    tabUrl: state.tab?.kind === 'known-ats' ? state.tab.url : null,
    preparedUrl: state.prepared?.jobUrl,
  });
  if (!state.prepared) { setError('No prepared application to fill. Click Back, then Prepare first.'); return; }
  if (state.tab?.kind !== 'known-ats') {
    setError(`Can't fill — the current tab is "${state.tab?.kind ?? 'unknown'}". Switch back to the apply page in Chrome, then click Fill again.`);
    return;
  }
  if (state.tab.url !== state.prepared.jobUrl) {
    log.warn('tab URL diverged from prepared jobUrl', { tabUrl: state.tab.url, preparedUrl: state.prepared.jobUrl });
  }
  setProgress('Filling the page…');
  try {
    const { artifact, report } = await send<FillNowResult>({ type: 'fillNow', tabId: state.tab.tabId, url: state.tab.url, prior: state.prepared });
    state.prepared = artifact; state.report = report; state.sub = 'report'; setProgress(null);
  } catch (e) { setError(String((e as Error).message)); }
}

// On Re-open Review from the Report screen, wipe everything we filled so the
// user starts the next Fill from a clean slate (no leftover values from prior
// pass, no stale attachments). Best-effort: if clear fails we still navigate
// to Review so the user isn't stuck.
async function handleReopenReview(): Promise<void> {
  if (state.prepared && state.tab?.kind === 'known-ats') {
    try {
      setProgress('Clearing the form for a clean Review…');
      await send({
        type: 'clearAppliedFields',
        tabId: state.tab.tabId,
        url: state.tab.url,
        schema: state.prepared.formSchema,
      });
    } catch (e) {
      log.warn('clear failed', e);
    }
  }
  // Promote anything from the last Fill that didn't actually land (unfillable
  // failures + needsReview / sensitive flags) to a 'review' pill on the Review
  // screen, so the user immediately sees which rows they need to fix manually
  // instead of having to remember the Report.
  if (state.report && state.prepared) {
    const merged: typeof state.prepared.valueMap = { ...state.prepared.valueMap };
    const needsAttention = [
      ...state.report.unfillable,
      ...state.report.needsReview,
      ...state.report.sensitive,
    ];
    for (const f of needsAttention) {
      const prior = merged[f.selector];
      if (prior && prior.flagged !== 'review') {
        merged[f.selector] = { ...prior, flagged: 'review' };
      }
    }
    state.prepared = { ...state.prepared, valueMap: merged };
  }
  setProgress(null);
  state.sub = 'review';
  paint();
}

// "Clear & start over" from Review: wipe the apply-page form, delete the
// cached PreparedJob artifact, reset the controller, and route back to Detect
// so the next Prepare starts truly fresh. The user is asked to confirm in the
// view layer (the button click already counts; we don't double-prompt).
async function handleClearEverything(): Promise<void> {
  log.debug('clear everything click', { hasPrepared: !!state.prepared, tabKind: state.tab?.kind });
  setProgress('Clearing everything…');
  // 1. Wipe the apply-page form (if we're on the right tab).
  if (state.prepared && state.tab?.kind === 'known-ats' && state.tab.url === state.prepared.jobUrl) {
    try {
      await send({
        type: 'clearAppliedFields',
        tabId: state.tab.tabId,
        url: state.tab.url,
        schema: state.prepared.formSchema,
      });
    } catch (e) { log.warn('clear page failed', e); }
  }
  // 2. Delete the saved artifact for this jobUrl so re-Prepare doesn't
  //    silently hydrate from cache.
  if (state.prepared) {
    try { await send({ type: 'deleteArtifact', jobUrl: state.prepared.jobUrl }); }
    catch (e) { log.warn('delete artifact failed', e); }
  }
  // 3. Reset controller state and route to Detect.
  state.prepared = null;
  state.report = null;
  state.sub = 'detect';
  setProgress(null);
}

async function handleRegenerateField(selector: string, hint?: string): Promise<ValueEntry> {
  if (!state.prepared) throw new Error('No prepared application.');
  const field = state.prepared.formSchema.fields.find((f) => f.selector === selector);
  if (!field) throw new Error(`Field not in schema: ${selector}`);
  log.debug('regen field', { selector, hasHint: !!hint?.trim() });
  return await send<ValueEntry>({ type: 'regenerateAnswer', field, jdText: state.prepared.jdText, hint });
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
      void hydrateFromCache(event.state.url)
        .then(() => paint())
        .catch((e) => setError(String((e as Error).message)));
      return;
    }
    state.sub = 'detect'; paint();
  } else if (event.kind === 'prepare-progress') {
    setProgressStep(event.step, event.message);
  } else if (event.kind === 'fill-progress') {
    setProgressStep(event.step, event.message);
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
  state = { sub: 'loading', tab: null, prepared: null, report: null, progress: null, error: null, masterProfile: null, designSpec: null };
  if (!listenerAttached) {
    chrome.runtime.onMessage.addListener((msg) => { onBroadcast(msg); });
    listenerAttached = true;
  }
  try {
    // Profile/api-key still required.
    const profile = await send<StoredProfile>({ type: 'getProfile' });
    if (!profile) { setError('Finish setup first (no master profile saved).'); return; }
    state.masterProfile = profile.masterProfile;
    state.designSpec = profile.designSpec;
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

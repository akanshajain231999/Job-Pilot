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
// so the user sees concrete activity instead of a single static line. etaSec is
// the rough expected duration — shown alongside live "X s elapsed" so the user
// has a sense of whether things are on track or slow. Estimates come from rough
// observed latencies (Claude calls typically 4-8s, DOM ops <1s, PDF render ~2s).
type StepInfo = { etaSec: number; messages: string[] };
const PROGRESS_LABELS: Record<string, StepInfo> = {
  jd: {
    etaSec: 2,
    messages: [
      'Reading the job description with Claude…',
      'Picking out the must-haves the team wants…',
      'Mapping the role to your background…',
    ],
  },
  tailor: {
    etaSec: 7,
    messages: [
      'Tailoring your resume to this role with Claude…',
      'Re-emphasizing the work that fits this JD…',
      'Choosing keywords a recruiter will scan for…',
      'Tightening bullets so every line earns its space…',
    ],
  },
  cover: {
    etaSec: 6,
    messages: [
      'Drafting your cover letter with Claude…',
      'Connecting your real experience to what they need…',
      'Aiming for confident, not effusive…',
    ],
  },
  'read-form': {
    etaSec: 1,
    messages: [
      'Reading the application form…',
      'Cataloging every field, dropdown, and file input…',
      'Tagging custom questions vs profile fields…',
    ],
  },
  map: {
    etaSec: 8,
    messages: [
      'Drafting form answers with Claude…',
      'Matching your profile to each question…',
      'Calibrating confidence so tricky ones get flagged…',
    ],
  },
  'render-pdfs': {
    etaSec: 3,
    messages: [
      'Typesetting your resume PDF…',
      'Embedding fonts and laying out the page…',
      'Rendering your cover letter to PDF…',
    ],
  },
  fill: {
    etaSec: 1,
    messages: [
      'Filling the application page…',
      'Attaching your resume and cover letter…',
      'Final pass — nothing gets submitted automatically…',
    ],
  },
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
      });
      return;
    case 'report':
      renderReport(root, state.report!, { onReopen: () => { state.sub = 'review'; paint(); } });
      return;
  }
}

let progressTimer: ReturnType<typeof setInterval> | null = null;
function clearProgressTimer(): void {
  if (progressTimer !== null) { clearInterval(progressTimer); progressTimer = null; }
}
function setError(msg: string): void { clearProgressTimer(); state.error = msg; state.progress = null; paint(); }
function setProgress(msg: string | null): void { clearProgressTimer(); state.progress = msg; state.error = null; paint(); }
function setProgressStep(step: string): void {
  const info: StepInfo = PROGRESS_LABELS[step] ?? { etaSec: 5, messages: ['Working…'] };
  clearProgressTimer();
  const startedAt = Date.now();
  let idx = 0;
  let nextSwitch = startedAt + PROGRESS_TICK_MS;
  const render = (): void => {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    state.progress = `${info.messages[idx]!}  (~${info.etaSec}s · ${elapsed}s elapsed)`;
    paint();
  };
  state.error = null;
  render();
  // One 500ms timer drives both the elapsed counter and the message cycle —
  // saves wiring two intervals and keeps tick/cycle in sync.
  progressTimer = setInterval(() => {
    if (info.messages.length > 1 && Date.now() >= nextSwitch) {
      idx = (idx + 1) % info.messages.length;
      nextSwitch = Date.now() + PROGRESS_TICK_MS;
    }
    render();
  }, 500);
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

async function handleRegenerateField(selector: string): Promise<ValueEntry> {
  if (!state.prepared) throw new Error('No prepared application.');
  const field = state.prepared.formSchema.fields.find((f) => f.selector === selector);
  if (!field) throw new Error(`Field not in schema: ${selector}`);
  log.debug('regen field', { selector });
  return await send<ValueEntry>({ type: 'regenerateAnswer', field, jdText: state.prepared.jdText });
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
    setProgressStep(event.step);
  } else if (event.kind === 'fill-progress') {
    setProgressStep(event.step);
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

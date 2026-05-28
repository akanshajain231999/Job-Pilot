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

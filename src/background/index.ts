import type { Message, PushEvent, AtsKind, JobPosting } from '../shared/types';
import * as storage from './storage';
import { callClaude } from './anthropic-client';
import { tailorResumePrompt, coverLetterPrompt } from '../shared/prompts';
import { classify } from './ats-detector';
import { scrapeActiveTab } from './scrape-coordinator';
import { stageFill, fillActiveTab, probeForGreenhouseForm } from './fill-coordinator';
import { fetchWebsiteContent } from './website-fetcher';

const MODEL = 'claude-sonnet-4-6';

let panelPort: chrome.runtime.Port | null = null;

chrome.runtime.onConnect.addListener(port => {
  if (port.name !== 'panel') return;
  panelPort = port;
  pushAtsForActiveTab();
  port.onDisconnect.addListener(() => { if (panelPort === port) panelPort = null; });
});

function push(ev: PushEvent): void {
  panelPort?.postMessage(ev);
}

async function pushAtsForActiveTab(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const kind: AtsKind = tab?.url ? classify(tab.url) : null;
  push({ type: 'atsChanged', kind });
}

chrome.tabs.onActivated.addListener(() => { pushAtsForActiveTab(); });
chrome.tabs.onUpdated.addListener((_id, changeInfo, tab) => {
  if (tab.active && (changeInfo.url || changeInfo.status === 'complete')) pushAtsForActiveTab();
});

chrome.runtime.onMessage.addListener((msg: Message, _sender, sendResponse) => {
  handle(msg).then(r => sendResponse({ ok: true, data: r })).catch(e => sendResponse({ ok: false, error: String(e?.message ?? e) }));
  return true;
});

async function handle(msg: Message): Promise<unknown> {
  switch (msg.type) {
    case 'getProfile':           return storage.getProfile();
    case 'setProfilePart': {
      const cur = (await storage.getProfile()) ?? blankProfile();
      const next = {
        ...cur,
        ...msg.patch,
        preferences: { ...cur.preferences, ...(msg.patch.preferences ?? {}) },
        contact: { ...cur.contact, ...(msg.patch.contact ?? {}) },
      };
      await storage.setProfile(next);
      return next;
    }
    case 'updateProfile':        await storage.setProfile(msg.profile); return null;
    case 'getApplicationData':   return storage.getApplicationData();
    case 'updateApplicationData':await storage.setApplicationData(msg.data); return null;
    case 'getApiKey':            return storage.getApiKey();
    case 'setApiKey':            await storage.setApiKey(msg.apiKey); return null;
    case 'classifyActiveTab': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      return tab?.url ? classify(tab.url) : null;
    }
    case 'scrape': {
      const jd = await scrapeActiveTab();
      if (jd) await chrome.storage.session.set({ lastJd: jd });
      return jd;
    }
    case 'tailor':               return runTailor(msg.jobUrl);
    case 'writeCoverLetter':     return runCoverLetter(msg.jobUrl);
    case 'preFillCheck': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return { hasForm: false };
      const hasForm = await probeForGreenhouseForm(tab.id);
      return { hasForm };
    }
    case 'stageFill': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return { error: 'no_active_tab' };
      const [profile, appData, apiKey, jdCache, artifacts] = await Promise.all([
        storage.getProfile(),
        storage.getApplicationData(),
        storage.getApiKey(),
        chrome.storage.session.get('lastJd'),
        storage.listArtifacts(),
      ]);
      if (!profile || !appData || !apiKey) return { error: 'missing_prerequisites' };
      const jd = jdCache.lastJd as JobPosting | undefined;
      if (!jd) return { error: 'no_jd_cached' };
      const tailored = artifacts.filter(a => a.kind === 'tailored-resume' && a.jobUrl === jd.url).pop();
      const cover = artifacts.filter(a => a.kind === 'cover-letter' && a.jobUrl === jd.url).pop();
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
        model: MODEL,
        hasWebsitePermission,
      });
      return staged;
    }
    case 'fill': {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return null;
      return fillActiveTab({
        tabId: tab.id,
        canonical: msg.canonical,
        byFieldId: msg.byFieldId,
        acknowledgedSkips: msg.acknowledgedSkips,
      });
    }
    case 'listArtifacts':        return storage.listArtifacts();
    case 'deleteArtifact':       await storage.deleteArtifact(msg.id); return null;
  }
}

async function runTailor(jobUrl: string): Promise<{ artifactId: string } | null> {
  const [profile, apiKey, jdCache] = await Promise.all([
    storage.getProfile(),
    storage.getApiKey(),
    chrome.storage.session.get('lastJd'),
  ]);
  const jd = jdCache.lastJd as JobPosting | undefined;
  if (!profile || !apiKey || !jd) return null;
  const websiteText = await maybeFetchWebsite(profile.personalWebsiteUrl);
  const md = await callClaude({ apiKey, model: MODEL, prompt: tailorResumePrompt(profile, jd, websiteText) });
  const artifactId = crypto.randomUUID();
  await storage.saveArtifact({ kind: 'tailored-resume', jobUrl, markdown: md, createdAt: new Date().toISOString(), id: artifactId });
  pushChunked('tailorChunk', md);
  push({ type: 'tailorDone', artifactId });
  return { artifactId };
}

async function runCoverLetter(jobUrl: string): Promise<{ artifactId: string } | null> {
  const [profile, apiKey, jdCache, artifacts] = await Promise.all([
    storage.getProfile(),
    storage.getApiKey(),
    chrome.storage.session.get('lastJd'),
    storage.listArtifacts(),
  ]);
  const jd = jdCache.lastJd as JobPosting | undefined;
  if (!profile || !apiKey || !jd) return null;
  const tailored = artifacts.filter(a => a.kind === 'tailored-resume' && a.jobUrl === jobUrl).pop();
  const websiteText = await maybeFetchWebsite(profile.personalWebsiteUrl);
  const md = await callClaude({ apiKey, model: MODEL, prompt: coverLetterPrompt(profile, tailored?.markdown ?? null, jd, websiteText) });
  const artifactId = crypto.randomUUID();
  await storage.saveArtifact({ kind: 'cover-letter', jobUrl, markdown: md, createdAt: new Date().toISOString(), id: artifactId });
  pushChunked('coverLetterChunk', md);
  push({ type: 'coverLetterDone', artifactId });
  return { artifactId };
}

function pushChunked(type: 'tailorChunk' | 'coverLetterChunk', text: string): void {
  const CHUNK = 200;
  for (let i = 0; i < text.length; i += CHUNK) {
    push({ type, text: text.slice(i, i + CHUNK) } as PushEvent);
  }
}

function blankProfile() {
  return {
    resumeMarkdown: '',
    personalWebsiteUrl: null,
    preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
    contact: { name: '', email: '', phone: null, links: [] },
  };
}

async function maybeFetchWebsite(url: string | null): Promise<string> {
  if (!url) return '';
  try {
    const granted = await chrome.permissions.contains({ origins: [originGlob(url)] });
    if (!granted) return '';
    return await fetchWebsiteContent(url);
  } catch {
    return '';
  }
}

function originGlob(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}/*`;
  } catch {
    return '';
  }
}

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

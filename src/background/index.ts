import type { Message, MasterProfile, DesignSpec } from '../shared/types';
import * as storage from './storage';
import * as artifacts from './artifacts';
import { validateKey } from './anthropic-client';
import { parseResume } from './profile-parser';
import { fetchJobDescription, fetchJdFromActiveTab } from './jd-fetch';
import { tailorResume, writeCoverLetter } from './tailor';
import { renderResumePdf, renderCoverPdf } from './pdf-renderer';
import { createLogger, initDebugFromStorage } from '../shared/logger';
import { detectInTab, fillApplicationPage, clearApplicationPage } from './fill-coordinator';
import { prepareApplication, regeneratePreparation, fillNow, regenerateAnswer } from './apply-orchestrator';
import './ats-state'; // side-effect: attaches tab listeners at top level
import { getCurrentTabState } from './ats-state';

const log = createLogger('bg');
void initDebugFromStorage();

async function requireApiKey(): Promise<string> {
  const apiKey = await storage.getApiKey();
  if (!apiKey) throw new Error('No API key set.');
  return apiKey;
}

async function requireProfile(): Promise<{ masterProfile: MasterProfile; designSpec: DesignSpec }> {
  const profile = await storage.getProfile();
  if (!profile) throw new Error('No master profile saved.');
  return profile;
}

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
    case 'parseResume':    return parseResume(await requireApiKey(), msg.pdfBase64);
    case 'fetchJd':        return fetchJobDescription(msg.url);
    case 'fetchJdFromTab': return fetchJdFromActiveTab();
    case 'tailorResume': {
      const { masterProfile } = await requireProfile();
      return tailorResume(await requireApiKey(), masterProfile, msg.jdText, msg.pages);
    }
    case 'writeCoverLetter': {
      const { masterProfile } = await requireProfile();
      return writeCoverLetter(await requireApiKey(), masterProfile, msg.jdText);
    }
    case 'renderResumePdf': {
      const { masterProfile, designSpec } = await requireProfile();
      return renderResumePdf(masterProfile, msg.tailored, designSpec);
    }
    case 'renderCoverPdf': {
      const { masterProfile, designSpec } = await requireProfile();
      return renderCoverPdf(masterProfile, msg.letterText, designSpec);
    }
    case 'saveArtifact':   return artifacts.saveArtifact(msg.artifact);
    case 'listArtifacts':  return artifacts.listArtifacts();
    case 'getArtifact':    return artifacts.getArtifact(msg.jobUrl);
    case 'deleteArtifact': await artifacts.deleteArtifact(msg.jobUrl); return null;
    case 'detectForm':     return detectInTab(msg.tabId, msg.origin);
    case 'fillPage': {
      const { masterProfile } = await requireProfile();
      const artifact = await artifacts.getArtifact(msg.jobUrl);
      if (!artifact) throw new Error('No saved artifact for this job. Generate the resume/cover first.');
      return fillApplicationPage(msg.tabId, msg.origin, masterProfile, artifact, await requireApiKey());
    }
    case 'getTabState':    return getCurrentTabState();
    case 'prepareApplication':    return prepareApplication(msg.tabId, msg.url);
    case 'regeneratePreparation': return regeneratePreparation(msg.prior);
    case 'fillNow':               return fillNow(msg.tabId, msg.url, msg.prior);
    case 'clearAppliedFields': {
      const origin = new URL(msg.url).origin + '/*';
      await clearApplicationPage(msg.tabId, origin, msg.schema);
      return null;
    }
    case 'regenerateAnswer':      return regenerateAnswer(msg.field, msg.jdText, msg.hint);
    case 'getDebug':       return storage.getDebug();
    case 'setDebug':       await storage.setDebugMode(msg.on); return null;
  }
}

chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});
log.info('service worker booted');

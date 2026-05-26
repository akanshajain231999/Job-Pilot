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

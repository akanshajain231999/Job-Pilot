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

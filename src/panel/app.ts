import type { Message, StoredProfile, ParsedResume } from '../shared/types';
import { createLogger, initDebugFromStorage } from '../shared/logger';
import { renderApiKey } from './views/setup-api-key';
import { renderResume } from './views/setup-resume';
import { renderReview } from './views/setup-review';
import { renderMain } from './views/main';
import { renderSettings } from './views/settings';
import { renderDocumentReview } from './views/document-review';
import { renderEditProfile } from './views/edit-profile';
import { mountApply } from './apply-controller';

const log = createLogger('panel');

export type View = 'api-key' | 'resume' | 'review' | 'main' | 'settings' | 'documents' | 'apply' | 'edit-profile';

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
    case 'main':     void renderMain(view); break;
    case 'settings': void renderSettings(view); break;
    case 'documents': void renderDocumentReview(view); break;
    case 'apply':    void mountApply(view); break;
    case 'edit-profile': void renderEditProfile(view); break;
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

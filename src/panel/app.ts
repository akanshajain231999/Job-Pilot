import type { Message, PushEvent, AtsKind, Profile } from '../shared/types';
import { renderOnboarding } from './views/onboarding';
import { renderMain } from './views/main';
import { renderSettings } from './views/settings';
import { renderApplicationData } from './views/application-data';

export type View = 'onboarding' | 'main' | 'application-data' | 'settings';

export type AppState = {
  view: View;
  atsKind: AtsKind;
};

const state: AppState = { view: 'onboarding', atsKind: null };

const port = chrome.runtime.connect({ name: 'panel' });
port.onMessage.addListener((ev: PushEvent) => {
  if (ev.type === 'atsChanged') {
    state.atsKind = ev.kind;
    bus.dispatchEvent(new CustomEvent('atsChanged', { detail: ev.kind }));
  } else {
    bus.dispatchEvent(new CustomEvent(ev.type, { detail: ev }));
  }
});

export const bus = new EventTarget();

export async function send<T = unknown>(msg: Message): Promise<T> {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) throw new Error(res?.error ?? 'message failed');
  return res.data as T;
}

export function navigate(view: View): void {
  state.view = view;
  render();
}

export function getState(): Readonly<AppState> {
  return state;
}

function render(): void {
  renderNav();
  const root = document.getElementById('view')!;
  root.innerHTML = '';
  switch (state.view) {
    case 'onboarding':       renderOnboarding(root); return;
    case 'main':             renderMain(root); return;
    case 'application-data': void renderApplicationData(root); return;
    case 'settings':         void renderSettings(root); return;
  }
}

function renderNav(): void {
  const nav = document.getElementById('nav')!;
  nav.innerHTML = '';
  if (state.view === 'onboarding') return;
  for (const v of ['main', 'settings'] as const) {
    const btn = document.createElement('button');
    btn.textContent = v === 'main' ? 'Main' : 'Settings';
    if (state.view === v) btn.classList.add('active');
    btn.onclick = () => navigate(v);
    nav.appendChild(btn);
  }
}

async function boot(): Promise<void> {
  const profile = await send<Profile | null>({ type: 'getProfile' });
  const apiKey = await send<string | null>({ type: 'getApiKey' });
  state.view = (profile && apiKey) ? 'main' : 'onboarding';
  render();
}

boot();

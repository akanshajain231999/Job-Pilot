import { send, navigate } from '../app';
import type { Profile } from '../../shared/types';

type Step = 1 | 2 | 3;
const state = { step: 1 as Step, draft: blank() };

function blank(): Profile {
  return {
    resumeMarkdown: '',
    preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
    contact: { name: '', email: '', phone: null, links: [] },
  };
}

export function renderOnboarding(root: HTMLElement): void {
  root.innerHTML = '';
  if (state.step === 1) return renderStep1(root);
  if (state.step === 2) return renderStep2(root);
  return renderStep3(root);
}

function renderStep1(root: HTMLElement): void {
  root.insertAdjacentHTML('beforeend', `
    <h2>Step 1 of 3 — Paste your resume</h2>
    <p>Plain text or markdown. We'll use this as the base for every tailored resume.</p>
    <textarea id="resume" rows="14" placeholder="# Jane Doe&#10;- Did X at Y..."></textarea>
    <div style="margin-top:8px"><button class="primary" id="next">Next</button></div>
  `);
  const ta = root.querySelector<HTMLTextAreaElement>('#resume')!;
  ta.value = state.draft.resumeMarkdown;
  root.querySelector<HTMLButtonElement>('#next')!.onclick = () => {
    state.draft.resumeMarkdown = ta.value.trim();
    if (state.draft.resumeMarkdown.length < 20) { alert('Paste at least a paragraph of resume content.'); return; }
    state.step = 2; renderOnboarding(root);
  };
}

function renderStep2(root: HTMLElement): void {
  root.insertAdjacentHTML('beforeend', `
    <h2>Step 2 of 3 — Preferences and contact</h2>
    <label>Full name<input id="name" /></label>
    <label>Email<input id="email" type="email" /></label>
    <label>Target roles (comma-separated)<input id="roles" /></label>
    <label>Locations<input id="locations" /></label>
    <label>LinkedIn URL<input id="linkedin" /></label>
    <label>GitHub URL<input id="github" /></label>
    <div style="margin-top:8px">
      <button id="back">Back</button>
      <button class="primary" id="next">Next</button>
    </div>
  `);
  const get = (id: string) => root.querySelector<HTMLInputElement>('#' + id)!;
  get('name').value = state.draft.contact.name;
  get('email').value = state.draft.contact.email;
  get('roles').value = state.draft.preferences.targetRoles.join(', ');
  get('locations').value = state.draft.preferences.locations.join(', ');
  get('linkedin').value = state.draft.contact.links.find(l => l.label === 'LinkedIn')?.url ?? '';
  get('github').value = state.draft.contact.links.find(l => l.label === 'GitHub')?.url ?? '';

  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => { state.step = 1; renderOnboarding(root); };
  root.querySelector<HTMLButtonElement>('#next')!.onclick = () => {
    state.draft.contact.name = get('name').value.trim();
    state.draft.contact.email = get('email').value.trim();
    state.draft.preferences.targetRoles = csv(get('roles').value);
    state.draft.preferences.locations = csv(get('locations').value);
    state.draft.contact.links = [];
    if (get('linkedin').value.trim()) state.draft.contact.links.push({ label: 'LinkedIn', url: get('linkedin').value.trim() });
    if (get('github').value.trim()) state.draft.contact.links.push({ label: 'GitHub', url: get('github').value.trim() });
    if (!state.draft.contact.name || !state.draft.contact.email) { alert('Name and email required.'); return; }
    state.step = 3; renderOnboarding(root);
  };
}

function renderStep3(root: HTMLElement): void {
  root.insertAdjacentHTML('beforeend', `
    <h2>Step 3 of 3 — Anthropic API key</h2>
    <p>Stored locally only. Used to call <code>api.anthropic.com</code> directly.</p>
    <label>API key<input id="apiKey" type="password" placeholder="sk-ant-..." /></label>
    <div style="margin-top:8px">
      <button id="back">Back</button>
      <button class="primary" id="finish">Finish</button>
    </div>
  `);
  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => { state.step = 2; renderOnboarding(root); };
  root.querySelector<HTMLButtonElement>('#finish')!.onclick = async () => {
    const key = root.querySelector<HTMLInputElement>('#apiKey')!.value.trim();
    if (!key.startsWith('sk-')) { alert('Key should start with "sk-".'); return; }
    await send({ type: 'updateProfile', profile: state.draft });
    await send({ type: 'setApiKey', apiKey: key });
    navigate('main');
  };
}

function csv(s: string): string[] {
  return s.split(',').map(x => x.trim()).filter(Boolean);
}

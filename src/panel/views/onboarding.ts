import { send, navigate } from '../app';
import type { Profile } from '../../shared/types';
import * as pdfjsLib from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('panel/pdf.worker.min.mjs');

async function extractTextFromFile(file: File): Promise<string> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const text = content.items.map(it => ('str' in it ? it.str : '')).join(' ');
      pages.push(text);
    }
    return pages.join('\n\n');
  }
  return await file.text();
}

type Step = 1 | 2 | 3;
const state = { step: 1 as Step, draft: blank() };

function blank(): Profile {
  return {
    resumeMarkdown: '',
    personalWebsiteUrl: null,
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
    <h2>Step 1 of 3 — Your resume</h2>
    <p>Attach a file (PDF / .txt / .md) or paste below. The text fills the editor — you can clean it up before saving.</p>
    <label style="display:flex; align-items:center; gap:8px; margin-bottom:8px">
      <input type="file" id="resumeFile" accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown" />
      <span id="fileStatus" style="color:#555"></span>
    </label>
    <textarea id="resume" rows="14" placeholder="# Jane Doe&#10;- Did X at Y..."></textarea>
    <div style="margin-top:8px"><button class="primary" id="next">Next</button></div>
  `);
  const ta = root.querySelector<HTMLTextAreaElement>('#resume')!;
  const status = root.querySelector<HTMLSpanElement>('#fileStatus')!;
  ta.value = state.draft.resumeMarkdown;

  root.querySelector<HTMLInputElement>('#resumeFile')!.onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    status.textContent = `Reading ${file.name}…`;
    try {
      const text = await extractTextFromFile(file);
      ta.value = text.trim();
      status.textContent = `Loaded ${file.name} (${text.length} chars). Edit below if needed.`;
    } catch (err) {
      status.textContent = `Could not read file: ${String(err)}`;
    }
  };

  root.querySelector<HTMLButtonElement>('#next')!.onclick = () => {
    state.draft.resumeMarkdown = ta.value.trim();
    if (state.draft.resumeMarkdown.length < 20) { alert('Attach a resume file or paste at least a paragraph.'); return; }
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
    <label>Personal website (optional)
      <input id="website" type="url" placeholder="https://yourname.example.com" />
      <small style="display:block; color:#555">Public URL Claude can read for additional context about your projects and writing.</small>
    </label>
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
  get('website').value = state.draft.personalWebsiteUrl ?? '';

  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => { state.step = 1; renderOnboarding(root); };
  root.querySelector<HTMLButtonElement>('#next')!.onclick = async () => {
    state.draft.contact.name = get('name').value.trim();
    state.draft.contact.email = get('email').value.trim();
    state.draft.preferences.targetRoles = csv(get('roles').value);
    state.draft.preferences.locations = csv(get('locations').value);
    state.draft.contact.links = [];
    if (get('linkedin').value.trim()) state.draft.contact.links.push({ label: 'LinkedIn', url: get('linkedin').value.trim() });
    if (get('github').value.trim()) state.draft.contact.links.push({ label: 'GitHub', url: get('github').value.trim() });
    if (!state.draft.contact.name || !state.draft.contact.email) { alert('Name and email required.'); return; }
    const websiteRaw = get('website').value.trim();
    let websiteUrl: string | null = null;
    if (websiteRaw) {
      try {
        const u = new URL(websiteRaw);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('bad scheme');
        websiteUrl = websiteRaw;
        try {
          await chrome.permissions.request({ origins: [`${u.protocol}//${u.host}/*`] });
        } catch {
          // user denied permission; URL is saved anyway, but content won't be fetched
        }
      } catch {
        alert('Personal website URL must start with http:// or https://');
        return;
      }
    }
    state.draft.personalWebsiteUrl = websiteUrl;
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
